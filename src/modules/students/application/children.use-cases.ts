import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Role } from '../../../common/auth/role.js';
import {
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ageInYears } from '../../../common/time/age.js';
import { IdentityFacade, isoDate } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { CLOSED_WITH_GUARDIAN } from '../domain/guardian-consent.js';
import { type ChildLink, StudentRepository } from '../infrastructure/student.repository.js';
import type { AddChildBody, ChildResponse, UpdateChildBody } from '../students.contracts.js';

const MAX_CHILDREN = 10;

/** Fields a parent may change for a minor who has their own login. */
const LEARNING_FIELDS: ReadonlySet<keyof UpdateChildBody> = new Set([
  'relation',
  'learningObjective',
  'currentLevel',
  'genderPreference',
]);

@Injectable()
export class ChildrenUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentRepository,
    private readonly identity: IdentityFacade,
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
  ) {}

  async list(actor: Actor): Promise<ChildResponse[]> {
    return (await this.students.listChildren(actor.userId)).map(toChild);
  }

  /** A parent adds a child profile without a login (PRD §5). */
  async add(actor: Actor, body: AddChildBody, client: ClientMeta): Promise<ChildResponse> {
    await this.assertChildAge(body.dateOfBirth);
    const [guardianConsentVersion, monitoringVersion] = await Promise.all([
      this.settings.get('legal.guardianConsentVersion'),
      this.settings.get('legal.monitoringVersion'),
    ]);

    const childUserId = await this.prisma.$transaction(async (tx) => {
      const parent = await this.identity.findUser(actor.userId, tx);
      if (!parent) {
        throw new NotFoundError('user-not-found', 'The user no longer exists.');
      }
      if ((await this.students.countChildren(actor.userId, tx)) >= MAX_CHILDREN) {
        throw new InvalidInputError(
          'too-many-children',
          `A parent can add up to ${MAX_CHILDREN} children.`,
        );
      }
      const guardian = await this.students.ensureGuardianForUser(parent, tx);
      const child = await this.identity.createChildUser(
        {
          fullName: body.fullName,
          dateOfBirth: body.dateOfBirth,
          gender: body.gender,
          preferredLanguage: parent.preferredLanguage,
          timezone: parent.timezone,
          country: parent.country,
        },
        tx,
      );
      const profile = await this.students.createProfile(
        child.id,
        {
          learningObjective: body.learningObjective,
          currentLevel: body.currentLevel,
          genderPreference: body.genderPreference,
        },
        'GRANTED',
        tx,
      );
      await this.students.link(guardian.id, profile.id, body.relation, true, tx);
      const consentBase = { subjectUserId: child.id, grantedById: actor.userId, ...client };
      await this.identity.recordConsents(
        [
          { ...consentBase, type: 'GUARDIAN', version: guardianConsentVersion },
          { ...consentBase, type: 'CLASS_MONITORING', version: monitoringVersion },
        ],
        tx,
      );
      await this.identity.grantRole(child.id, Role.Student, actor.userId, tx);
      await this.audit.record(
        { actorId: actor.userId, action: 'child.added', entityType: 'user', entityId: child.id },
        tx,
      );
      return child.id;
    });

    return this.readBack(actor, childUserId);
  }

  /**
   * `PATCH /me/children/:id`: corrects a child profile. A minor with their own
   * login keeps their name, date of birth and gender themself.
   */
  async update(actor: Actor, childUserId: string, body: UpdateChildBody): Promise<ChildResponse> {
    if (body.dateOfBirth) {
      await this.assertChildAge(body.dateOfBirth);
    }
    await this.prisma.$transaction(async (tx) => {
      const link = await this.requireLink(actor, childUserId, tx);
      const fields = Object.keys(body) as (keyof UpdateChildBody)[];
      if (link.student.user.keycloakId && fields.some((field) => !LEARNING_FIELDS.has(field))) {
        throw new ForbiddenError(
          'child-manages-own-profile',
          'This learner has their own login and keeps their name, date of birth and gender up to date themself.',
        );
      }
      const userData = {
        ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
        ...(body.dateOfBirth !== undefined ? { dateOfBirth: body.dateOfBirth } : {}),
        ...(body.gender !== undefined ? { gender: body.gender } : {}),
      };
      if (Object.keys(userData).length > 0) {
        await tx.user.update({ where: { id: childUserId }, data: userData });
      }
      const profileData = {
        ...(body.learningObjective !== undefined
          ? { learningObjective: body.learningObjective }
          : {}),
        ...(body.currentLevel !== undefined ? { currentLevel: body.currentLevel } : {}),
        ...(body.genderPreference !== undefined ? { genderPreference: body.genderPreference } : {}),
      };
      if (Object.keys(profileData).length > 0) {
        await tx.studentProfile.update({ where: { id: link.studentId }, data: profileData });
      }
      if (body.relation !== undefined) {
        await tx.guardianStudent.update({
          where: {
            guardianId_studentId: { guardianId: link.guardianId, studentId: link.studentId },
          },
          data: { relation: body.relation },
        });
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'child.updated',
          entityType: 'user',
          entityId: childUserId,
          metadata: { fields: fields.sort() },
        },
        tx,
      );
    });
    return this.readBack(actor, childUserId);
  }

  /**
   * `POST /me/children/:id/archive`: hides a child without a login and stops
   * new bookings and classes; history stays. Open bookings must end first.
   */
  async archive(actor: Actor, childUserId: string): Promise<ChildResponse> {
    await this.prisma.$transaction(async (tx) => {
      const link = await this.requireLink(actor, childUserId, tx);
      if (link.student.user.keycloakId) {
        throw new InvalidStateError(
          'child-has-login',
          'This learner has their own login. Remove yourself as guardian instead.',
        );
      }
      if (link.student.archivedAt) {
        throw new InvalidStateError('child-archived', 'This child profile is already archived.');
      }
      await this.assertNoOpenBookings(link.studentId, tx);
      await tx.studentProfile.update({
        where: { id: link.studentId },
        data: { archivedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'child.archived',
          entityType: 'user',
          entityId: childUserId,
        },
        tx,
      );
    });
    return this.readBack(actor, childUserId);
  }

  /** `POST /me/children/:id/restore`. */
  async restore(actor: Actor, childUserId: string): Promise<ChildResponse> {
    await this.prisma.$transaction(async (tx) => {
      const link = await this.requireLink(actor, childUserId, tx);
      if (!link.student.archivedAt) {
        throw new InvalidStateError('child-not-archived', 'This child profile is not archived.');
      }
      if ((await this.students.countChildren(actor.userId, tx)) >= MAX_CHILDREN) {
        throw new InvalidInputError(
          'too-many-children',
          `A parent can add up to ${MAX_CHILDREN} children.`,
        );
      }
      await tx.studentProfile.update({
        where: { id: link.studentId },
        data: { archivedAt: null },
      });
      // A child closed along with this parent's account comes back with it.
      await tx.user.updateMany({
        where: {
          id: childUserId,
          keycloakId: null,
          status: 'DEACTIVATED',
          statusReason: CLOSED_WITH_GUARDIAN,
        },
        data: { status: 'ACTIVE', statusReason: null, statusChangedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'child.restored',
          entityType: 'user',
          entityId: childUserId,
        },
        tx,
      );
    });
    return this.readBack(actor, childUserId);
  }

  /**
   * `DELETE /me/children/:id/guardian`: the parent stops being this learner's
   * guardian. Allowed for a minor with their own login, or when another
   * guardian remains; a child without a login needs a guardian, so archive it
   * instead. A minor left without a confirmed guardian must name a new one.
   */
  async unlink(actor: Actor, childUserId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const link = await this.requireLink(actor, childUserId, tx);
      const others = await tx.guardianStudent.findMany({
        where: { studentId: link.studentId, guardianId: { not: link.guardianId } },
        include: { guardian: { select: { userId: true } } },
      });
      const otherAccounts = others.filter((other) => other.guardian.userId !== null);
      if (!link.student.user.keycloakId && otherAccounts.length === 0) {
        throw new InvalidStateError(
          'child-needs-guardian',
          'A child without a login needs a guardian. Archive the profile instead.',
        );
      }
      await this.assertNoOpenBookings(link.studentId, tx);
      await tx.guardianStudent.delete({
        where: {
          guardianId_studentId: { guardianId: link.guardianId, studentId: link.studentId },
        },
      });
      const nextPrimary = otherAccounts[0];
      if (link.isPrimary && nextPrimary) {
        await tx.guardianStudent.update({
          where: {
            guardianId_studentId: {
              guardianId: nextPrimary.guardianId,
              studentId: link.studentId,
            },
          },
          data: { isPrimary: true },
        });
      }
      if (link.student.user.keycloakId && otherAccounts.length === 0) {
        await tx.studentProfile.update({
          where: { id: link.studentId },
          data: { guardianConsentStatus: 'DECLINED' },
        });
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'guardian.unlinked',
          entityType: 'student',
          entityId: link.studentId,
        },
        tx,
      );
    });
  }

  private async assertChildAge(dateOfBirth: Date): Promise<void> {
    const [adultAge, minChildAge] = await Promise.all([
      this.settings.get('students.adultAge'),
      this.settings.get('students.minChildAge'),
    ]);
    const age = ageInYears(dateOfBirth, new Date());
    if (age >= adultAge) {
      throw new InvalidInputError(
        'child-is-adult',
        `Learners aged ${adultAge} or older register with their own account.`,
      );
    }
    if (age < minChildAge) {
      throw new InvalidInputError(
        'child-too-young',
        `Children can join from the age of ${minChildAge}.`,
        { minChildAge },
      );
    }
  }

  private async assertNoOpenBookings(studentId: string, tx: Tx): Promise<void> {
    const open = await this.students.openBookingCount([studentId], tx);
    if (open > 0) {
      throw new InvalidStateError(
        'child-has-open-bookings',
        'This child has bookings that are still open. Cancel or finish them first.',
        { open },
      );
    }
  }

  private async requireLink(actor: Actor, childUserId: string, tx: Tx): Promise<ChildLink> {
    const link = await this.students.findChildLink(actor.userId, childUserId, tx);
    if (!link) {
      throw new NotFoundError('child-not-found', 'The child does not exist.');
    }
    return link;
  }

  private async readBack(actor: Actor, childUserId: string): Promise<ChildResponse> {
    const link = await this.students.findChildLink(actor.userId, childUserId);
    if (!link) {
      throw new NotFoundError('child-not-found', 'The child could not be read back.');
    }
    return toChild(link);
  }
}

function toChild(link: ChildLink): ChildResponse {
  return {
    id: link.student.user.id,
    studentId: link.student.id,
    fullName: link.student.user.fullName,
    dateOfBirth: isoDate(link.student.user.dateOfBirth),
    gender: link.student.user.gender,
    relation: link.relation,
    learningObjective: link.student.learningObjective,
    currentLevel: link.student.currentLevel,
    genderPreference: link.student.genderPreference,
    hasLogin: link.student.user.keycloakId !== null,
    archived: link.student.archivedAt !== null,
    guardianConsentStatus: link.student.guardianConsentStatus,
    isPrimary: link.isPrimary,
  };
}
