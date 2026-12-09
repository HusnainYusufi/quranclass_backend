import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { hasStaffPermission } from '../../../common/auth/staff-access.js';
import { ForbiddenError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import { ClassesFacade, type SessionSummary } from '../../classes/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StudentsFacade } from '../../students/index.js';
import { type TeacherSummary, TeachersFacade } from '../../teachers/index.js';

export type ViewerRole = 'USTAD' | 'LEARNER' | 'STAFF';

export interface SessionAccess {
  readonly session: SessionSummary;
  readonly role: ViewerRole;
  /** The actor's Ustad profile when role is USTAD. */
  readonly teacher: TeacherSummary | null;
}

/** Staff permissions that may read a learner's lessons, assessments and progress. */
const STAFF_READERS = [
  Permission.AssessmentsReview,
  Permission.StudentsRead,
  Permission.ClassesMonitor,
  Permission.CertificatesApprove,
] as const;

/**
 * Ownership checks for the learning module (ARCHITECTURE §8). A role alone is
 * never enough: the Ustad must teach the learner, a parent must guard them.
 */
@Injectable()
export class LearningAccess {
  private readonly staffMfaRequired: boolean;

  constructor(
    private readonly classes: ClassesFacade,
    private readonly students: StudentsFacade,
    private readonly teachers: TeachersFacade,
    private readonly settings: SettingsFacade,
    config: ConfigService<Env, true>,
  ) {
    this.staffMfaRequired = config.get('STAFF_MFA_REQUIRED', { infer: true });
  }

  /**
   * True when the actor holds any of the permissions. Applies the staff MFA
   * rule the guard applies to @RequirePermissions routes.
   */
  hasStaff(actor: Actor, ...anyOf: readonly Permission[]): boolean {
    return hasStaffPermission(actor, this.staffMfaRequired, ...anyOf);
  }

  requireStaff(actor: Actor, ...anyOf: readonly Permission[]): void {
    if (!this.hasStaff(actor, ...anyOf)) {
      throw new ForbiddenError('permission-required', 'You do not have permission to do this.', {
        anyOf,
      });
    }
  }

  /** The actor's Ustad profile, which must be ACTIVE to teach. */
  async activeTeacher(actor: Actor): Promise<TeacherSummary> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher || teacher.status !== 'ACTIVE') {
      throw new ForbiddenError('not-an-active-ustad', 'Only an active Ustad can do this.');
    }
    return teacher;
  }

  /** Who the actor is for this class. Unrelated callers get 404, so IDs reveal nothing. */
  async forSession(actor: Actor, sessionId: string): Promise<SessionAccess> {
    const session = await this.classes.getSession(sessionId);
    if (!session) {
      throw classNotFound();
    }
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (teacher?.id === session.teacherId) {
      return { session, role: 'USTAD', teacher };
    }
    if (await this.students.canActFor(actor.userId, session.studentId)) {
      return { session, role: 'LEARNER', teacher: null };
    }
    if (this.hasStaff(actor, ...STAFF_READERS)) {
      return { session, role: 'STAFF', teacher: null };
    }
    throw classNotFound();
  }

  /**
   * Who the actor is for this learner. An Ustad qualifies while ACTIVE and
   * teaching the learner now or within `teachers.formerStudentAccessDays` of
   * their last class (PRD §28: access to former learners is time-limited).
   */
  async forStudent(actor: Actor, studentId: string): Promise<ViewerRole> {
    if (await this.students.canActFor(actor.userId, studentId)) {
      return 'LEARNER';
    }
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (teacher?.status === 'ACTIVE' && (await this.teachesNowOrRecently(teacher.id, studentId))) {
      return 'USTAD';
    }
    if (this.hasStaff(actor, ...STAFF_READERS)) {
      return 'STAFF';
    }
    throw new NotFoundError('student-not-found', 'The learner does not exist.');
  }

  /** The actor as an active Ustad who teaches this learner now or recently. */
  async teacherOfStudent(actor: Actor, studentId: string): Promise<TeacherSummary> {
    const teacher = await this.activeTeacher(actor);
    if (!(await this.teachesNowOrRecently(teacher.id, studentId))) {
      throw new ForbiddenError('not-your-learner', 'You do not teach this learner.');
    }
    return teacher;
  }

  private async teachesNowOrRecently(teacherId: string, studentId: string): Promise<boolean> {
    const days = await this.settings.get('teachers.formerStudentAccessDays');
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return this.classes.hasSessionWithSince(teacherId, studentId, since);
  }
}

export function classNotFound(): NotFoundError {
  return new NotFoundError('class-not-found', 'The class does not exist.');
}
