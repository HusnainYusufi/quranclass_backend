import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Role } from '../../../common/auth/role.js';
import { InvalidInputError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ageInYears } from '../../../common/time/age.js';
import { IdentityFacade, isoDate } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { type ChildLink, StudentRepository } from '../infrastructure/student.repository.js';
import type { AddChildBody, ChildResponse } from '../students.contracts.js';

const MAX_CHILDREN = 10;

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
    const adultAge = await this.settings.get('students.adultAge');
    if (ageInYears(body.dateOfBirth, new Date()) >= adultAge) {
      throw new InvalidInputError(
        'child-is-adult',
        `Learners aged ${adultAge} or older register with their own account.`,
      );
    }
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

    const added = (await this.students.listChildren(actor.userId)).find(
      (link) => link.student.user.id === childUserId,
    );
    if (!added) {
      throw new NotFoundError('child-not-found', 'The child could not be read back.');
    }
    return toChild(added);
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
  };
}
