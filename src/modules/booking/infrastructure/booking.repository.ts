import { Injectable } from '@nestjs/common';
import type {
  Agreement,
  AgreementAcceptance,
  AgreementParty,
  Booking,
  BookingPeriod,
  BookingRequest,
  BookingStatus,
  CancellationRequest,
  CancellationStatus,
  PeriodStatus,
  Prisma,
  RequestStatus,
} from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

export type BookingWithRelations = Booking & {
  periods: BookingPeriod[];
  agreement: (Agreement & { acceptances: AgreementAcceptance[] }) | null;
  cancellations: CancellationRequest[];
};

const fullInclude = {
  periods: { orderBy: { sequence: 'asc' } },
  agreement: { include: { acceptances: true } },
  cancellations: { where: { status: 'PENDING' } },
} satisfies Prisma.BookingInclude;

/** Statuses in which a learner has an ongoing booking with an Ustad. */
export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = ['CONFIRMED', 'PAST_DUE'];

@Injectable()
export class BookingRepository {
  constructor(private readonly prisma: PrismaService) {}

  private db(tx?: Tx): Tx {
    return tx ?? this.prisma;
  }

  // ── Requests ──────────────────────────────────────────────────────────────

  createRequest(tx: Tx, data: Prisma.BookingRequestUncheckedCreateInput): Promise<BookingRequest> {
    return tx.bookingRequest.create({ data });
  }

  findRequest(
    id: string,
    tx?: Tx,
  ): Promise<(BookingRequest & { booking: { id: string } | null }) | null> {
    return this.db(tx).bookingRequest.findUnique({
      where: { id },
      include: { booking: { select: { id: true } } },
    });
  }

  async updateRequestIfStatus(
    tx: Tx,
    id: string,
    from: readonly RequestStatus[],
    data: Prisma.BookingRequestUncheckedUpdateManyInput,
  ): Promise<boolean> {
    const result = await tx.bookingRequest.updateMany({
      where: { id, status: { in: [...from] } },
      data,
    });
    return result.count === 1;
  }

  /** Newest first. */
  listRequests(
    where: Prisma.BookingRequestWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<(BookingRequest & { booking: { id: string } | null })[]> {
    return this.prisma.bookingRequest.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      include: { booking: { select: { id: true } } },
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }

  expiredRequests(now: Date, limit: number): Promise<BookingRequest[]> {
    return this.prisma.bookingRequest.findMany({
      where: { status: 'PENDING', expiresAt: { lte: now } },
      orderBy: { expiresAt: 'asc' },
      take: limit,
    });
  }

  /** Trials a learner has used or is using: pending requests and live trial bookings. */
  async countTrials(studentId: string): Promise<number> {
    const [requests, bookings] = await Promise.all([
      this.prisma.bookingRequest.count({
        where: { studentId, type: 'TRIAL', status: 'PENDING' },
      }),
      this.prisma.booking.count({
        where: {
          studentId,
          type: 'TRIAL',
          status: { in: ['AWAITING_PAYMENT', 'CONFIRMED', 'PAST_DUE', 'COMPLETED'] },
        },
      }),
    ]);
    return requests + bookings;
  }

  // ── Bookings ──────────────────────────────────────────────────────────────

  createBooking(tx: Tx, data: Prisma.BookingUncheckedCreateInput): Promise<Booking> {
    return tx.booking.create({ data });
  }

  /**
   * Takes the booking's row lock for the rest of the transaction. Payment and
   * agreement acceptance may arrive together; each re-reads after this, so
   * one of them always sees both and confirms.
   */
  async lockBooking(tx: Tx, id: string): Promise<boolean> {
    const result = await tx.booking.updateMany({ where: { id }, data: { updatedAt: new Date() } });
    return result.count === 1;
  }

  /** The Ustad's bookings in the given statuses, oldest first. */
  findForTeacher(
    teacherId: string,
    statuses: readonly BookingStatus[],
  ): Promise<{ studentId: string; status: BookingStatus; createdAt: Date }[]> {
    return this.prisma.booking.findMany({
      where: { teacherId, status: { in: [...statuses] } },
      select: { studentId: true, status: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  findStudentIds(ids: readonly string[]): Promise<{ id: string; studentId: string }[]> {
    return this.prisma.booking.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, studentId: true },
    });
  }

  findBooking(id: string, tx?: Tx): Promise<Booking | null> {
    return this.db(tx).booking.findUnique({ where: { id } });
  }

  findBookingFull(id: string, tx?: Tx): Promise<BookingWithRelations | null> {
    return this.db(tx).booking.findUnique({ where: { id }, include: fullInclude });
  }

  async updateBookingIfStatus(
    tx: Tx,
    id: string,
    from: readonly BookingStatus[],
    data: Prisma.BookingUncheckedUpdateManyInput,
    extra: Prisma.BookingWhereInput = {},
  ): Promise<boolean> {
    const result = await tx.booking.updateMany({
      where: { ...extra, id, status: { in: [...from] } },
      data,
    });
    return result.count === 1;
  }

  /** Newest first. */
  listBookings(
    where: Prisma.BookingWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<Booking[]> {
    return this.prisma.booking.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }

  /** First-period holds that ran out. */
  expiredHolds(now: Date, cursor: string | undefined, limit: number): Promise<Booking[]> {
    return this.prisma.booking.findMany({
      where: {
        status: 'AWAITING_PAYMENT',
        holdExpiresAt: { lte: now },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: 'asc' },
      take: limit,
    });
  }

  /** Renewal holds that ran out (confirmed bookings with an unpaid next period). */
  expiredRenewalHolds(now: Date, cursor: string | undefined, limit: number): Promise<Booking[]> {
    return this.prisma.booking.findMany({
      where: {
        status: 'CONFIRMED',
        holdExpiresAt: { lte: now },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: 'asc' },
      take: limit,
    });
  }

  /** Confirmed monthly bookings without a pending renewal. */
  renewalCandidates(cursor: string | undefined, limit: number): Promise<Booking[]> {
    return this.prisma.booking.findMany({
      where: {
        status: 'CONFIRMED',
        autoRenew: true,
        holdExpiresAt: null,
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: 'asc' },
      take: limit,
    });
  }

  async countActiveStudents(tx: Tx, teacherId: string): Promise<number> {
    const rows = await tx.booking.findMany({
      where: { teacherId, status: { in: [...ACTIVE_BOOKING_STATUSES] } },
      distinct: ['studentId'],
      select: { studentId: true },
    });
    return rows.length;
  }

  // ── Periods ───────────────────────────────────────────────────────────────

  createPeriod(tx: Tx, data: Prisma.BookingPeriodUncheckedCreateInput): Promise<BookingPeriod> {
    return tx.bookingPeriod.create({ data });
  }

  findPeriod(id: string, tx?: Tx): Promise<BookingPeriod | null> {
    return this.db(tx).bookingPeriod.findUnique({ where: { id } });
  }

  latestPeriod(bookingId: string, tx?: Tx): Promise<BookingPeriod | null> {
    return this.db(tx).bookingPeriod.findFirst({
      where: { bookingId },
      orderBy: { sequence: 'desc' },
    });
  }

  latestPaidPeriod(bookingId: string, tx?: Tx): Promise<BookingPeriod | null> {
    return this.db(tx).bookingPeriod.findFirst({
      where: { bookingId, status: 'PAID' },
      orderBy: { sequence: 'desc' },
    });
  }

  periods(bookingId: string, tx?: Tx): Promise<BookingPeriod[]> {
    return this.db(tx).bookingPeriod.findMany({
      where: { bookingId },
      orderBy: { sequence: 'asc' },
    });
  }

  async updatePeriodIfStatus(
    tx: Tx,
    id: string,
    from: readonly PeriodStatus[],
    status: PeriodStatus,
  ): Promise<boolean> {
    const result = await tx.bookingPeriod.updateMany({
      where: { id, status: { in: [...from] } },
      data: { status },
    });
    return result.count === 1;
  }

  async cancelUnpaidPeriods(tx: Tx, bookingId: string): Promise<void> {
    await tx.bookingPeriod.updateMany({
      where: { bookingId, status: 'PENDING_PAYMENT' },
      data: { status: 'CANCELLED' },
    });
  }

  // ── Agreements ────────────────────────────────────────────────────────────

  createAgreement(
    tx: Tx,
    data: { bookingId: string; templateVersion: string; terms: Prisma.InputJsonValue },
  ): Promise<Agreement> {
    return tx.agreement.create({ data });
  }

  findAgreementByBooking(
    bookingId: string,
    tx?: Tx,
  ): Promise<(Agreement & { acceptances: AgreementAcceptance[] }) | null> {
    return this.db(tx).agreement.findUnique({
      where: { bookingId },
      include: { acceptances: { orderBy: { acceptedAt: 'asc' } } },
    });
  }

  /** Records an acceptance once; returns false when this party already accepted. */
  async accept(
    tx: Tx,
    data: {
      agreementId: string;
      userId: string;
      party: AgreementParty;
      version: string;
      ipAddress: string | null;
      userAgent: string | null;
    },
  ): Promise<boolean> {
    const result = await tx.agreementAcceptance.createMany({ data: [data], skipDuplicates: true });
    return result.count === 1;
  }

  // ── Cancellations ─────────────────────────────────────────────────────────

  createCancellation(
    tx: Tx,
    data: Prisma.CancellationRequestUncheckedCreateInput,
  ): Promise<CancellationRequest> {
    return tx.cancellationRequest.create({ data });
  }

  findCancellation(id: string, tx?: Tx): Promise<CancellationRequest | null> {
    return this.db(tx).cancellationRequest.findUnique({ where: { id } });
  }

  async updateCancellationIfStatus(
    tx: Tx,
    id: string,
    from: readonly CancellationStatus[],
    data: Prisma.CancellationRequestUncheckedUpdateManyInput,
  ): Promise<boolean> {
    const result = await tx.cancellationRequest.updateMany({
      where: { id, status: { in: [...from] } },
      data,
    });
    return result.count === 1;
  }

  /** Oldest first, so the queue is worked in order. */
  listCancellations(
    where: Prisma.CancellationRequestWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<CancellationRequest[]> {
    return this.prisma.cancellationRequest.findMany({
      where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: limit + 1,
    });
  }

  bookingCancellations(bookingId: string): Promise<CancellationRequest[]> {
    return this.prisma.cancellationRequest.findMany({
      where: { bookingId },
      orderBy: { id: 'desc' },
    });
  }
}
