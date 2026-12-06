import { Injectable } from '@nestjs/common';
import type {
  BookingStatus,
  BookingType,
  LearnerLevel,
  Specialization,
} from '../../generated/prisma/client.js';
import { StudentsFacade } from '../students/index.js';
import { TeachersFacade } from '../teachers/index.js';
import { BookingRepository } from './infrastructure/booking.repository.js';

export interface BookingSummary {
  readonly id: string;
  readonly studentId: string;
  readonly teacherId: string;
  readonly payerId: string;
  readonly packageId: string;
  readonly type: BookingType;
  readonly status: BookingStatus;
  readonly specialization: Specialization;
  readonly level: LearnerLevel;
  readonly durationMinutes: number;
  readonly timezone: string;
}

/** The booking module's API for other modules (reviews, support, reporting). */
@Injectable()
export class BookingFacade {
  constructor(
    private readonly repository: BookingRepository,
    private readonly students: StudentsFacade,
    private readonly teachers: TeachersFacade,
  ) {}

  async findBooking(bookingId: string): Promise<BookingSummary | null> {
    const booking = await this.repository.findBooking(bookingId);
    if (!booking) {
      return null;
    }
    return {
      id: booking.id,
      studentId: booking.studentId,
      teacherId: booking.teacherId,
      payerId: booking.payerId,
      packageId: booking.packageId,
      type: booking.type,
      status: booking.status,
      specialization: booking.specialization,
      level: booking.level,
      durationMinutes: booking.durationMinutes,
      timezone: booking.timezone,
    };
  }

  /** Booking id to learner (student profile) id, for labelling lists in other modules. */
  async studentIdsFor(bookingIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const unique = [...new Set(bookingIds)];
    if (unique.length === 0) {
      return new Map();
    }
    const rows = await this.repository.findStudentIds(unique);
    return new Map(rows.map((row) => [row.id, row.studentId]));
  }

  /** True when the user is the payer, the learner, a guardian of the learner, or the Ustad. */
  async isParty(userId: string, bookingId: string): Promise<boolean> {
    const booking = await this.repository.findBooking(bookingId);
    if (!booking) {
      return false;
    }
    if (booking.payerId === userId) {
      return true;
    }
    if (await this.students.canActFor(userId, booking.studentId)) {
      return true;
    }
    const teacher = await this.teachers.findSummary(booking.teacherId);
    return teacher?.userId === userId;
  }
}
