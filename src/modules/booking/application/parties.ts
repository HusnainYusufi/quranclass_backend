import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { hasStaffPermission } from '../../../common/auth/staff-access.js';
import { ForbiddenError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import { StudentsFacade } from '../../students/index.js';
import { type TeacherSummary, TeachersFacade } from '../../teachers/index.js';

export type PartyRole = 'PAYER' | 'LEARNER' | 'USTAD' | 'STAFF';

export interface PartyRefs {
  readonly payerId: string;
  readonly studentId: string;
  readonly teacherId: string;
}

/** Who the caller is in a request or booking. Ownership checks (§8 access rules). */
@Injectable()
export class BookingParties {
  private readonly staffMfaRequired: boolean;

  constructor(
    private readonly teachers: TeachersFacade,
    private readonly students: StudentsFacade,
    config: ConfigService<Env, true>,
  ) {
    this.staffMfaRequired = config.get('STAFF_MFA_REQUIRED', { infer: true });
  }

  async roleIn(actor: Actor, refs: PartyRefs): Promise<PartyRole | null> {
    if (actor.userId === refs.payerId) {
      return 'PAYER';
    }
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (teacher?.id === refs.teacherId) {
      return 'USTAD';
    }
    if (await this.students.canActFor(actor.userId, refs.studentId)) {
      return 'LEARNER';
    }
    if (hasStaffPermission(actor, this.staffMfaRequired, Permission.BookingsManage)) {
      return 'STAFF';
    }
    return null;
  }

  /** The caller's role, or 404 so that IDs of other people's bookings reveal nothing. */
  async requireRole(actor: Actor, refs: PartyRefs, notFound: () => Error): Promise<PartyRole> {
    const role = await this.roleIn(actor, refs);
    if (!role) {
      throw notFound();
    }
    return role;
  }

  async ownTeacher(actor: Actor): Promise<TeacherSummary> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    return teacher;
  }

  /** The Ustad of a booking or request, for names and their user ID. */
  teacherSummary(teacherId: string): Promise<TeacherSummary | null> {
    return this.teachers.findSummary(teacherId);
  }

  /** The caller must be the Ustad of this request or booking. */
  async requireUstad(actor: Actor, teacherId: string): Promise<TeacherSummary> {
    const teacher = await this.ownTeacher(actor);
    if (teacher.id !== teacherId) {
      throw new ForbiddenError('not-your-booking', 'This belongs to another Ustad.');
    }
    return teacher;
  }
}

export const requestNotFound = () =>
  new NotFoundError('booking-request-not-found', 'The booking request does not exist.');
export const bookingNotFound = () =>
  new NotFoundError('booking-not-found', 'The booking does not exist.');
export const cancellationNotFound = () =>
  new NotFoundError('cancellation-not-found', 'The cancellation request does not exist.');
