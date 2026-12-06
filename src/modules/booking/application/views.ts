import { Injectable } from '@nestjs/common';
import { toIsoDate } from '../../../common/time/zoned.js';
import type {
  Booking,
  BookingRequest,
  CancellationRequest,
} from '../../../generated/prisma/client.js';
import { CatalogFacade, type PackageView } from '../../catalog/index.js';
import { type StudentSummary, StudentsFacade } from '../../students/index.js';
import { type TeacherSummary, TeachersFacade } from '../../teachers/index.js';
import {
  type BookingRequestView,
  type BookingSummaryView,
  type CancellationView,
  weeklySlotsSchema,
} from '../booking.contracts.js';
import type { WeeklySlot } from '../domain/schedule.js';

interface Lookups {
  readonly teachers: ReadonlyMap<string, TeacherSummary>;
  readonly students: ReadonlyMap<string, StudentSummary>;
  readonly packages: ReadonlyMap<string, PackageView>;
}

/** Reads stored weekly slots; bad JSON becomes an empty pattern instead of a crash. */
export function parseWeeklySlots(value: unknown): WeeklySlot[] {
  const parsed = weeklySlotsSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** Builds API views, loading names from other modules in batches. */
@Injectable()
export class BookingViews {
  constructor(
    private readonly teachers: TeachersFacade,
    private readonly students: StudentsFacade,
    private readonly catalog: CatalogFacade,
  ) {}

  async lookups(
    rows: readonly { teacherId: string; studentId: string; packageId: string }[],
  ): Promise<Lookups> {
    const [teachers, students, packages] = await Promise.all([
      this.teachers.findSummaries(rows.map((row) => row.teacherId)),
      this.students.findSummaries(rows.map((row) => row.studentId)),
      this.catalog.findPackages(rows.map((row) => row.packageId)),
    ]);
    return { teachers, students, packages };
  }

  async requests(
    rows: readonly (BookingRequest & { booking: { id: string } | null })[],
  ): Promise<BookingRequestView[]> {
    const lookups = await this.lookups(rows);
    return rows.map((row) => toRequestView(row, lookups));
  }

  async bookings(rows: readonly Booking[]): Promise<BookingSummaryView[]> {
    const lookups = await this.lookups(rows);
    return rows.map((row) => toBookingSummary(row, lookups));
  }
}

function teacherRef(lookups: Lookups, id: string) {
  const teacher = lookups.teachers.get(id);
  return {
    id,
    displayName: teacher?.displayName ?? 'Ustad',
    photoUrl: teacher?.photoUrl ?? null,
  };
}

function studentRef(lookups: Lookups, id: string) {
  return { id, name: lookups.students.get(id)?.fullName ?? 'Learner' };
}

function packageRef(lookups: Lookups, id: string, type: Booking['type']) {
  const pkg = lookups.packages.get(id);
  return {
    id,
    key: pkg?.key ?? 'unknown',
    name: pkg?.name ?? type,
    nameUr: pkg?.nameUr ?? null,
    type,
  };
}

export function toRequestView(
  row: BookingRequest & { booking: { id: string } | null },
  lookups: Lookups,
): BookingRequestView {
  return {
    id: row.id,
    status: row.status,
    type: row.type,
    specialization: row.specialization,
    level: row.level,
    durationMinutes: row.durationMinutes,
    timezone: row.timezone,
    startDate: toIsoDate(row.startDate),
    weeklySlots: parseWeeklySlots(row.weeklySlots),
    sessionStarts: row.sessionStarts.map((start) => start.toISOString()),
    teacher: teacherRef(lookups, row.teacherId),
    student: studentRef(lookups, row.studentId),
    package: packageRef(lookups, row.packageId, row.type),
    price: {
      currency: row.currency,
      subtotalMinor: row.subtotalMinor,
      discountMinor: row.discountMinor,
      totalMinor: row.totalMinor,
      couponCode: row.couponCode,
    },
    message: row.message,
    declineReason: row.declineReason,
    expiresAt: row.expiresAt.toISOString(),
    respondedAt: row.respondedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    bookingId: row.booking?.id ?? null,
  };
}

export function toBookingSummary(row: Booking, lookups: Lookups): BookingSummaryView {
  return {
    id: row.id,
    status: row.status,
    type: row.type,
    specialization: row.specialization,
    level: row.level,
    durationMinutes: row.durationMinutes,
    sessionsPerWeek: row.sessionsPerWeek,
    timezone: row.timezone,
    weeklySlots: parseWeeklySlots(row.weeklySlots),
    startDate: toIsoDate(row.startDate),
    autoRenew: row.autoRenew,
    holdExpiresAt: row.holdExpiresAt?.toISOString() ?? null,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    teacher: teacherRef(lookups, row.teacherId),
    student: studentRef(lookups, row.studentId),
    package: packageRef(lookups, row.packageId, row.type),
    createdAt: row.createdAt.toISOString(),
  };
}

export function toCancellationView(row: CancellationRequest): CancellationView {
  return {
    id: row.id,
    bookingId: row.bookingId,
    status: row.status,
    reasonCategory: row.reasonCategory,
    details: row.details,
    requestedById: row.requestedById,
    refundMinor: row.refundMinor,
    outcome:
      row.outcome && typeof row.outcome === 'object' && !Array.isArray(row.outcome)
        ? (row.outcome as Record<string, unknown>)
        : null,
    decisionNote: row.decisionNote,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
