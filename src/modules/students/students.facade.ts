import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Actor } from '../../common/auth/principal.js';
import { Role } from '../../common/auth/role.js';
import { ForbiddenError, NotFoundError } from '../../common/errors/domain-error.js';
import type {
  GuardianConsentStatus,
  LearnerLevel,
  Specialization,
} from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';
import { type ProfileLinks, ProfileLinksRegistry } from '../identity/index.js';
import { StudentRepository } from './infrastructure/student.repository.js';
import type { GuardianContactInput, LearnerInput } from './students.contracts.js';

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
  ) {}

  onModuleInit(): void {
    this.profileLinks.register('students', (userId) => this.linksFor(userId));
  }

  /** The user's own learner profile and the learners they guard. */
  async linksFor(
    userId: string,
  ): Promise<Pick<ProfileLinks, 'studentProfileId' | 'guardedStudentIds'>> {
    const rows = await this.prisma.studentProfile.findMany({
      where: { OR: [{ userId }, { guardians: { some: { guardian: { userId } } } }] },
      select: { id: true, userId: true },
      orderBy: { id: 'asc' },
    });
    return {
      studentProfileId: rows.find((row) => row.userId === userId)?.id ?? null,
      guardedStudentIds: rows.filter((row) => row.userId !== userId).map((row) => row.id),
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
    }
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
