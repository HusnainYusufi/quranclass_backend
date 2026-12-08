import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Actor } from '../../common/auth/principal.js';
import { Role } from '../../common/auth/role.js';
import {
  ForbiddenError,
  InvalidStateError,
  NotFoundError,
} from '../../common/errors/domain-error.js';
import { ageInYears } from '../../common/time/age.js';
import type {
  GuardianConsentRequestStatus,
  GuardianConsentStatus,
  LearnerLevel,
  Specialization,
  UserStatus,
} from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade, type ProfileLinks, ProfileLinksRegistry } from '../identity/index.js';
import { SettingsFacade } from '../settings/index.js';
import {
  GuardianConsentUseCases,
  type GuardianInvitation,
} from './application/guardian-consent.use-cases.js';
import {
  attendanceBlock,
  bookingBlock,
  type LearnerBlock,
  type LearnerFacts,
} from './domain/guardian-consent.js';
import { StudentRepository } from './infrastructure/student.repository.js';
import type { GuardianContactInput, LearnerInput } from './students.contracts.js';

export interface FamilyMember {
  readonly userId: string;
  readonly studentId: string;
  readonly fullName: string;
}

export interface FamilyView {
  readonly children: readonly {
    userId: string;
    studentId: string;
    fullName: string;
    relation: string;
    isPrimary: boolean;
    hasLogin: boolean;
    status: UserStatus;
    archived: boolean;
    guardianConsent: GuardianConsentStatus;
  }[];
  readonly guardians: readonly {
    userId: string | null;
    fullName: string;
    email: string | null;
    phone: string | null;
    relation: string;
    isPrimary: boolean;
  }[];
  readonly consentRequests: readonly {
    id: string;
    state: GuardianConsentRequestStatus | 'EXPIRED';
    createdAt: string;
    expiresAt: string;
    sentCount: number;
    decidedAt: string | null;
  }[];
}

export interface StudentSummary {
  readonly id: string;
  readonly userId: string;
  readonly fullName: string;
  readonly learningObjective: Specialization;
  readonly currentLevel: LearnerLevel;
  readonly guardianConsentStatus: GuardianConsentStatus;
  /** True for a child managed by a parent (no login of their own). */
  readonly managed: boolean;
}

/** The students module's public API. */
@Injectable()
export class StudentsFacade implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentRepository,
    private readonly profileLinks: ProfileLinksRegistry,
    private readonly identity: IdentityFacade,
    private readonly settings: SettingsFacade,
    private readonly guardianConsent: GuardianConsentUseCases,
  ) {}

  onModuleInit(): void {
    this.profileLinks.register('students', (userId) => this.linksFor(userId));
  }

  /** The user's own learner profile and the learners they guard. */
  async linksFor(
    userId: string,
  ): Promise<Pick<ProfileLinks, 'studentProfileId' | 'guardedStudentIds' | 'guardianConsent'>> {
    const rows = await this.prisma.studentProfile.findMany({
      where: { OR: [{ userId }, { guardians: { some: { guardian: { userId } } } }] },
      select: { id: true, userId: true, guardianConsentStatus: true },
      orderBy: { id: 'asc' },
    });
    const own = rows.find((row) => row.userId === userId);
    return {
      studentProfileId: own?.id ?? null,
      guardedStudentIds: rows.filter((row) => row.userId !== userId).map((row) => row.id),
      guardianConsent: own?.guardianConsentStatus ?? null,
    };
  }

  /** Creates the learner profile and, for a minor, the guardian contact they named. */
  async createLearner(
    userId: string,
    learner: LearnerInput,
    guardian: GuardianContactInput | undefined,
    tx: Tx,
  ): Promise<void> {
    const consent: GuardianConsentStatus = guardian ? 'PENDING' : 'NOT_REQUIRED';
    const profile = await this.students.createProfile(userId, learner, consent, tx);
    if (guardian) {
      const contact = await this.students.createGuardianContact(guardian, tx);
      await this.students.link(contact.id, profile.id, guardian.relation, true, tx);
      // The named guardian gets a link to confirm (PRD §5, §28).
      await this.guardianConsent.open({ id: profile.id, userId }, contact.id, tx);
    }
  }

  /**
   * Refuses a booking the actor may not make for this learner: an inactive or
   * archived learner, a minor without a confirmed guardian, or a minor booking
   * alone (their guardian books and pays for them, PRD §3).
   */
  async assertCanBook(actor: Actor, studentId: string): Promise<void> {
    const facts = await this.learnerFacts(studentId);
    throwBlock(bookingBlock(facts, actor.userId, await this.settings.get('students.adultAge')));
  }

  /**
   * Refuses a learner who may not attend classes now: inactive, archived, a
   * minor whose guardian has not confirmed, or without a current class
   * monitoring consent (PRD §11, §28).
   */
  async assertMayAttend(studentId: string): Promise<void> {
    const facts = await this.learnerFacts(studentId);
    throwBlock(attendanceBlock(facts, await this.settings.get('students.adultAge')));
    const active = await this.identity.activeConsentTypes(facts.userId);
    if (!active.has('CLASS_MONITORING')) {
      throw new InvalidStateError(
        'monitoring-consent-required',
        'Classes may be observed by authorized moderators. Accept the class monitoring notice in Settings to join.',
      );
    }
  }

  /** Open bookings and requests the user takes part in: as learner, guardian or payer. */
  async openBookingCountForUser(userId: string): Promise<number> {
    const studentIds = await this.studentIdsForUser(userId);
    return this.students.openBookingCount(studentIds, this.prisma, userId);
  }

  /** Children without a login whom only this user guards: they close with the parent's account. */
  async soleGuardedChildren(userId: string, tx: Tx = this.prisma): Promise<FamilyMember[]> {
    const links = await tx.guardianStudent.findMany({
      where: { guardian: { userId } },
      include: {
        student: {
          include: {
            user: { select: { id: true, fullName: true, keycloakId: true } },
            guardians: { include: { guardian: { select: { userId: true } } } },
          },
        },
      },
    });
    return links
      .filter(
        (link) =>
          link.student.user.keycloakId === null &&
          !link.student.guardians.some(
            (other) => other.guardian.userId !== null && other.guardian.userId !== userId,
          ),
      )
      .map((link) => ({
        userId: link.student.user.id,
        studentId: link.student.id,
        fullName: link.student.user.fullName,
      }));
  }

  /**
   * A guardian's account closes: their sole-guarded children without a login
   * are archived (and returned so identity can deactivate them), and their
   * other guardian links are removed, handing "primary" to another guardian.
   */
  async releaseGuardianships(userId: string, tx: Tx): Promise<FamilyMember[]> {
    const sole = await this.soleGuardedChildren(userId, tx);
    const soleIds = new Set(sole.map((child) => child.studentId));
    const now = new Date();
    if (sole.length > 0) {
      await tx.studentProfile.updateMany({
        where: { id: { in: [...soleIds] }, archivedAt: null },
        data: { archivedAt: now },
      });
    }
    const others = await tx.guardianStudent.findMany({
      where: { guardian: { userId }, studentId: { notIn: [...soleIds] } },
      include: { student: { select: { id: true, user: { select: { keycloakId: true } } } } },
    });
    for (const link of others) {
      await tx.guardianStudent.delete({
        where: { guardianId_studentId: { guardianId: link.guardianId, studentId: link.studentId } },
      });
      const next = await tx.guardianStudent.findFirst({
        where: { studentId: link.studentId, guardian: { userId: { not: null } } },
        orderBy: { createdAt: 'asc' },
      });
      if (link.isPrimary && next) {
        await tx.guardianStudent.update({
          where: {
            guardianId_studentId: { guardianId: next.guardianId, studentId: next.studentId },
          },
          data: { isPrimary: true },
        });
      }
      if (!next && link.student.user.keycloakId) {
        // A minor with a login loses their only confirmed guardian.
        await tx.studentProfile.update({
          where: { id: link.studentId },
          data: { guardianConsentStatus: 'DECLINED' },
        });
      }
    }
    return sole;
  }

  /** Staff view of a person's family: whom they guard, and who guards them. */
  async familyOf(userId: string): Promise<FamilyView> {
    const [guarded, own] = await Promise.all([
      this.prisma.guardianStudent.findMany({
        where: { guardian: { userId } },
        include: {
          student: {
            include: {
              user: { select: { id: true, fullName: true, keycloakId: true, status: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.studentProfile.findUnique({
        where: { userId },
        include: {
          guardians: { include: { guardian: true }, orderBy: { isPrimary: 'desc' } },
          consentRequests: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
      }),
    ]);
    const now = new Date();
    return {
      children: guarded.map((link) => ({
        userId: link.student.user.id,
        studentId: link.student.id,
        fullName: link.student.user.fullName,
        relation: link.relation,
        isPrimary: link.isPrimary,
        hasLogin: link.student.user.keycloakId !== null,
        status: link.student.user.status,
        archived: link.student.archivedAt !== null,
        guardianConsent: link.student.guardianConsentStatus,
      })),
      guardians: (own?.guardians ?? []).map((link) => ({
        userId: link.guardian.userId,
        fullName: link.guardian.fullName,
        email: link.guardian.email,
        phone: link.guardian.phone,
        relation: link.relation,
        isPrimary: link.isPrimary,
      })),
      consentRequests: (own?.consentRequests ?? []).map((request) => ({
        id: request.id,
        state:
          request.status === 'PENDING' && request.expiresAt <= now ? 'EXPIRED' : request.status,
        createdAt: request.createdAt.toISOString(),
        expiresAt: request.expiresAt.toISOString(),
        sentCount: request.sentCount,
        decidedAt: request.decidedAt?.toISOString() ?? null,
      })),
    };
  }

  /**
   * After staff correct a learner's date of birth: an adult no longer needs a
   * guardian, and a new minor does. A minor who signs in names a guardian
   * from Settings; a child without a login is already managed by a parent.
   */
  async reassessGuardianRequirement(userId: string, tx: Tx): Promise<void> {
    const profile = await tx.studentProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        guardianConsentStatus: true,
        user: { select: { dateOfBirth: true, keycloakId: true } },
      },
    });
    if (!profile?.user.dateOfBirth) {
      return;
    }
    const adultAge = await this.settings.get('students.adultAge');
    const minor = ageInYears(profile.user.dateOfBirth, new Date()) < adultAge;
    const current = profile.guardianConsentStatus;
    let next: GuardianConsentStatus = current;
    if (!minor && current !== 'NOT_REQUIRED') {
      next = 'NOT_REQUIRED';
      await tx.guardianConsentRequest.updateMany({
        where: { studentId: profile.id, status: 'PENDING' },
        data: { status: 'SUPERSEDED' },
      });
    } else if (minor && current === 'NOT_REQUIRED') {
      next = profile.user.keycloakId ? 'PENDING' : 'GRANTED';
    }
    if (next !== current) {
      await tx.studentProfile.update({
        where: { id: profile.id },
        data: { guardianConsentStatus: next },
      });
    }
  }

  /** For the notifications module: what to send a minor's guardian, or null once answered. */
  guardianInvitation(requestId: string): Promise<GuardianInvitation | null> {
    return this.guardianConsent.invitation(requestId);
  }

  private async learnerFacts(studentId: string): Promise<LearnerFacts> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { id: studentId },
      select: {
        userId: true,
        archivedAt: true,
        guardianConsentStatus: true,
        user: { select: { keycloakId: true, status: true, dateOfBirth: true } },
      },
    });
    if (!profile) {
      throw new NotFoundError('student-not-found', 'The learner does not exist.');
    }
    return {
      userId: profile.userId,
      hasLogin: profile.user.keycloakId !== null,
      userStatus: profile.user.status,
      archived: profile.archivedAt !== null,
      consent: profile.guardianConsentStatus,
      age: profile.user.dateOfBirth ? ageInYears(profile.user.dateOfBirth, new Date()) : null,
    };
  }

  async ensureParent(
    user: { id: string; fullName: string; email: string | null; phone: string | null },
    tx: Tx,
  ): Promise<void> {
    await this.students.ensureGuardianForUser(user, tx);
  }

  isGuardianOf(guardianUserId: string, studentUserId: string): Promise<boolean> {
    return this.students.isGuardianOf(guardianUserId, studentUserId);
  }

  /**
   * The learner the actor acts for. Without `studentId`, the actor's own
   * learner profile. With it, the actor's own profile or a child they guard.
   */
  async resolveForActor(actor: Actor, studentId?: string): Promise<StudentSummary> {
    const where = studentId ? { id: studentId } : { userId: actor.userId };
    const profile = await this.prisma.studentProfile.findUnique({
      where,
      include: { user: { select: { fullName: true, keycloakId: true } } },
    });
    if (!profile) {
      throw new NotFoundError('student-not-found', 'The learner does not exist.');
    }
    if (profile.userId !== actor.userId && !(await this.guardsStudent(actor, profile.id))) {
      throw new ForbiddenError('not-your-learner', 'You cannot act for this learner.');
    }
    return toSummary(profile);
  }

  /** Learner profiles the user may act for: their own and their children's. */
  async studentIdsForUser(userId: string): Promise<string[]> {
    const rows = await this.prisma.studentProfile.findMany({
      where: {
        OR: [{ userId }, { guardians: { some: { guardian: { userId } } } }],
      },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** True when the user is the student or a guardian of the student. */
  async canActFor(userId: string, studentId: string): Promise<boolean> {
    const count = await this.prisma.studentProfile.count({
      where: {
        id: studentId,
        OR: [{ userId }, { guardians: { some: { guardian: { userId } } } }],
      },
    });
    return count > 0;
  }

  async findSummaries(studentIds: readonly string[]): Promise<ReadonlyMap<string, StudentSummary>> {
    const rows = await this.prisma.studentProfile.findMany({
      where: { id: { in: [...new Set(studentIds)] } },
      include: { user: { select: { fullName: true, keycloakId: true } } },
    });
    return new Map(rows.map((row) => [row.id, toSummary(row)]));
  }

  /**
   * Records the assessed entry stage and level from a placement assessment
   * (PRD §13), in the caller's transaction.
   */
  async applyPlacement(
    tx: Tx,
    studentId: string,
    placement: { learningObjective: Specialization; currentLevel: LearnerLevel },
  ): Promise<void> {
    await tx.studentProfile.update({ where: { id: studentId }, data: placement });
  }

  /**
   * Users to notify about a learner: guardians with an account (primary
   * first), then the learner themself if they log in.
   */
  async contactUserIds(studentId: string): Promise<string[]> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { id: studentId },
      include: {
        user: { select: { id: true, keycloakId: true } },
        guardians: {
          include: { guardian: { select: { userId: true } } },
          orderBy: { isPrimary: 'desc' },
        },
      },
    });
    if (!profile) {
      return [];
    }
    const ids = profile.guardians
      .map((link) => link.guardian.userId)
      .filter((id): id is string => id !== null);
    if (profile.user.keycloakId) {
      ids.push(profile.user.id);
    }
    return [...new Set(ids)];
  }

  private async guardsStudent(actor: Actor, studentId: string): Promise<boolean> {
    if (!actor.roles.has(Role.Parent)) {
      return false;
    }
    const count = await this.prisma.guardianStudent.count({
      where: { studentId, guardian: { userId: actor.userId } },
    });
    return count > 0;
  }
}

function toSummary(profile: {
  id: string;
  userId: string;
  learningObjective: Specialization;
  currentLevel: LearnerLevel;
  guardianConsentStatus: GuardianConsentStatus;
  user: { fullName: string; keycloakId: string | null };
}): StudentSummary {
  return {
    id: profile.id,
    userId: profile.userId,
    fullName: profile.user.fullName,
    learningObjective: profile.learningObjective,
    currentLevel: profile.currentLevel,
    guardianConsentStatus: profile.guardianConsentStatus,
    managed: profile.user.keycloakId === null,
  };
}

const BLOCK_ERRORS: Record<NonNullable<LearnerBlock>, () => Error> = {
  'learner-inactive': () =>
    new InvalidStateError('learner-inactive', 'This learner’s account is not active.'),
  'learner-archived': () =>
    new InvalidStateError(
      'learner-archived',
      'This child profile is archived. Restore it to book or join classes.',
    ),
  'guardian-consent-required': () =>
    new InvalidStateError(
      'guardian-consent-required',
      "A guardian must confirm this learner's account before booking.",
    ),
  'guardian-must-book': () =>
    new ForbiddenError(
      'guardian-must-book',
      'Your parent or guardian books and pays for your classes from their account.',
    ),
};

function throwBlock(block: LearnerBlock): void {
  if (block) {
    throw BLOCK_ERRORS[block]();
  }
}
