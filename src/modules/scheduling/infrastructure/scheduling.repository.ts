import { Injectable } from '@nestjs/common';
import type {
  AvailabilityException,
  AvailabilityRule,
  ExceptionKind,
  Holiday,
  LearnerTimeOff,
  SlotReservation,
} from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

@Injectable()
export class SchedulingRepository {
  constructor(private readonly prisma: PrismaService) {}

  rules(teacherId: string): Promise<AvailabilityRule[]> {
    return this.prisma.availabilityRule.findMany({
      where: { teacherId },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
  }

  async replaceRules(
    tx: Tx,
    teacherId: string,
    timezone: string,
    windows: readonly { weekday: number; startMinute: number; endMinute: number }[],
  ): Promise<void> {
    await tx.availabilityRule.deleteMany({ where: { teacherId } });
    if (windows.length > 0) {
      await tx.availabilityRule.createMany({
        data: windows.map((window) => ({ teacherId, timezone, ...window })),
      });
    }
  }

  exceptions(teacherId: string, from: Date, to: Date): Promise<AvailabilityException[]> {
    return this.prisma.availabilityException.findMany({
      where: { teacherId, startsAt: { lt: to }, endsAt: { gt: from } },
      orderBy: { startsAt: 'asc' },
    });
  }

  createException(
    tx: Tx,
    data: {
      teacherId: string;
      kind: ExceptionKind;
      startsAt: Date;
      endsAt: Date;
      reason: string | null;
    },
  ): Promise<AvailabilityException> {
    return tx.availabilityException.create({ data });
  }

  findException(id: string): Promise<AvailabilityException | null> {
    return this.prisma.availabilityException.findUnique({ where: { id } });
  }

  async deleteException(tx: Tx, id: string): Promise<void> {
    await tx.availabilityException.delete({ where: { id } });
  }

  /** Holidays overlapping the date range (inclusive, ISO dates as DATE values). */
  holidays(fromDate: Date, toDate: Date): Promise<Holiday[]> {
    return this.prisma.holiday.findMany({
      where: { startsOn: { lte: toDate }, endsOn: { gte: fromDate } },
      orderBy: { startsOn: 'asc' },
    });
  }

  holidaysFrom(fromDate: Date, limit: number): Promise<Holiday[]> {
    return this.prisma.holiday.findMany({
      where: { endsOn: { gte: fromDate } },
      orderBy: { startsOn: 'asc' },
      take: limit,
    });
  }

  createHoliday(
    tx: Tx,
    data: {
      name: string;
      nameUr: string | null;
      startsOn: Date;
      endsOn: Date;
      createdById: string;
    },
  ): Promise<Holiday> {
    return tx.holiday.create({ data });
  }

  findHoliday(id: string): Promise<Holiday | null> {
    return this.prisma.holiday.findUnique({ where: { id } });
  }

  async deleteHoliday(tx: Tx, id: string): Promise<void> {
    await tx.holiday.delete({ where: { id } });
  }

  // ── Learner time off ─────────────────────────────────────────────────────

  /** Time off overlapping the date range (inclusive, ISO dates as DATE values). */
  learnerTimeOff(
    studentIds: readonly string[],
    fromDate: Date,
    toDate: Date,
  ): Promise<LearnerTimeOff[]> {
    return this.prisma.learnerTimeOff.findMany({
      where: {
        studentId: { in: [...studentIds] },
        startsOn: { lte: toDate },
        endsOn: { gte: fromDate },
      },
      orderBy: { startsOn: 'asc' },
    });
  }

  learnerTimeOffFrom(studentId: string, fromDate: Date, limit: number): Promise<LearnerTimeOff[]> {
    return this.prisma.learnerTimeOff.findMany({
      where: { studentId, endsOn: { gte: fromDate } },
      orderBy: { startsOn: 'asc' },
      take: limit,
    });
  }

  createLearnerTimeOff(
    tx: Tx,
    data: {
      studentId: string;
      startsOn: Date;
      endsOn: Date;
      timezone: string;
      reason: string | null;
      createdById: string;
    },
  ): Promise<LearnerTimeOff> {
    return tx.learnerTimeOff.create({ data });
  }

  findLearnerTimeOff(id: string): Promise<LearnerTimeOff | null> {
    return this.prisma.learnerTimeOff.findUnique({ where: { id } });
  }

  async deleteLearnerTimeOff(tx: Tx, id: string): Promise<void> {
    await tx.learnerTimeOff.delete({ where: { id } });
  }

  // ── Next-period reservations ─────────────────────────────────────────────

  /** Reservations of an Ustad or learner overlapping [from, to), except one booking's own. */
  reservations(
    filter: { teacherId?: string; studentId?: string },
    from: Date,
    to: Date,
    exceptBookingId?: string,
  ): Promise<SlotReservation[]> {
    const parties = [
      ...(filter.teacherId ? [{ teacherId: filter.teacherId }] : []),
      ...(filter.studentId ? [{ studentId: filter.studentId }] : []),
    ];
    if (parties.length === 0) {
      return Promise.resolve([]);
    }
    return this.prisma.slotReservation.findMany({
      where: {
        OR: parties,
        startsAt: { lt: to },
        endsAt: { gt: from },
        ...(exceptBookingId ? { bookingId: { not: exceptBookingId } } : {}),
      },
      orderBy: { startsAt: 'asc' },
    });
  }

  bookingReservations(bookingId: string, tx?: Tx): Promise<SlotReservation[]> {
    return (tx ?? this.prisma).slotReservation.findMany({
      where: { bookingId },
      orderBy: { startsAt: 'asc' },
    });
  }

  async replaceReservations(
    tx: Tx,
    bookingId: string,
    rows: readonly { teacherId: string; studentId: string; startsAt: Date; endsAt: Date }[],
  ): Promise<void> {
    await tx.slotReservation.deleteMany({ where: { bookingId } });
    if (rows.length > 0) {
      await tx.slotReservation.createMany({ data: rows.map((row) => ({ bookingId, ...row })) });
    }
  }

  async deleteReservations(tx: Tx, bookingId: string): Promise<number> {
    const result = await tx.slotReservation.deleteMany({ where: { bookingId } });
    return result.count;
  }

  /** Housekeeping: reservations whose time has passed hold nothing. */
  async deletePastReservations(before: Date): Promise<number> {
    const result = await this.prisma.slotReservation.deleteMany({
      where: { endsAt: { lt: before } },
    });
    return result.count;
  }
}
