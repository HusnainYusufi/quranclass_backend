import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import { toIsoDate } from '../../../common/time/zoned.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade, type InvoiceSummary } from '../../finance/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { StudentsFacade } from '../../students/index.js';
import type {
  AdminBookingListQuery,
  AdminRequestListQuery,
  BookingDetailView,
  BookingListQuery,
  BookingRequestView,
  BookingSummaryView,
  RequestListQuery,
} from '../booking.contracts.js';
import {
  BookingRepository,
  type BookingWithRelations,
} from '../infrastructure/booking.repository.js';
import { BookingParties, bookingNotFound, type PartyRole, requestNotFound } from './parties.js';
import { BookingViews, toBookingSummary } from './views.js';

/** Read side: lists and detail views with ownership checks (§8 access rules). */
@Injectable()
export class BookingQueries {
  constructor(
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
    private readonly views: BookingViews,
    private readonly students: StudentsFacade,
    private readonly classes: ClassesFacade,
    private readonly finance: FinanceFacade,
    private readonly identity: IdentityFacade,
  ) {}

  /** Requests the caller sent, or sent for a learner they act for. */
  async myRequests(actor: Actor, query: RequestListQuery): Promise<Page<BookingRequestView>> {
    const studentIds = await this.students.studentIdsForUser(actor.userId);
    return this.requestPage(
      {
        OR: [{ requestedById: actor.userId }, { studentId: { in: studentIds } }],
        ...(query.status ? { status: query.status } : {}),
      },
      query.cursor,
      query.limit,
    );
  }

  /** Requests sent to the calling Ustad. */
  async incomingRequests(actor: Actor, query: RequestListQuery): Promise<Page<BookingRequestView>> {
    const teacher = await this.parties.ownTeacher(actor);
    return this.requestPage(
      { teacherId: teacher.id, ...(query.status ? { status: query.status } : {}) },
      query.cursor,
      query.limit,
    );
  }

  adminRequests(query: AdminRequestListQuery): Promise<Page<BookingRequestView>> {
    return this.requestPage(
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
      },
      query.cursor,
      query.limit,
    );
  }

  async request(actor: Actor, requestId: string): Promise<BookingRequestView> {
    const request = await this.repository.findRequest(requestId);
    if (!request) {
      throw requestNotFound();
    }
    await this.parties.requireRole(
      actor,
      {
        payerId: request.requestedById,
        studentId: request.studentId,
        teacherId: request.teacherId,
      },
      requestNotFound,
    );
    const [view] = await this.views.requests([request]);
    if (!view) {
      throw requestNotFound();
    }
    return view;
  }

  async myBookings(actor: Actor, query: BookingListQuery): Promise<Page<BookingSummaryView>> {
    const status = query.status ? { status: query.status } : {};
    if (query.as === 'ustad') {
      const teacher = await this.parties.ownTeacher(actor);
      return this.bookingPage({ teacherId: teacher.id, ...status }, query.cursor, query.limit);
    }
    const studentIds = await this.students.studentIdsForUser(actor.userId);
    return this.bookingPage(
      { OR: [{ payerId: actor.userId }, { studentId: { in: studentIds } }], ...status },
      query.cursor,
      query.limit,
    );
  }

  async adminBookings(query: AdminBookingListQuery): Promise<Page<BookingSummaryView>> {
    const userIds = query.q ? await this.identity.findUserIdsMatching(query.q) : [];
    return this.bookingPage(
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.q
          ? {
              AND: [
                {
                  OR: [
                    { payerId: { in: userIds } },
                    { student: { userId: { in: userIds } } },
                    { teacher: { userId: { in: userIds } } },
                    { teacher: { displayName: { contains: query.q, mode: 'insensitive' } } },
                  ],
                },
              ],
            }
          : {}),
      },
      query.cursor,
      query.limit,
    );
  }

  async detail(actor: Actor, bookingId: string): Promise<BookingDetailView> {
    const booking = await this.repository.findBookingFull(bookingId);
    if (!booking) {
      throw bookingNotFound();
    }
    const role = await this.parties.requireRole(actor, booking, bookingNotFound);
    return this.toDetail(booking, role);
  }

  private async toDetail(
    booking: BookingWithRelations,
    role: PartyRole,
  ): Promise<BookingDetailView> {
    const [lookups, invoices, stats] = await Promise.all([
      this.views.lookups([booking]),
      this.finance.bookingInvoices(booking.id),
      this.classes.bookingSessionStats(booking.id),
    ]);
    const byPeriod = new Map<string, InvoiceSummary>();
    for (const invoice of invoices) {
      if (invoice.periodId) {
        byPeriod.set(invoice.periodId, invoice);
      }
    }
    const acceptedAt = (party: 'PAYER' | 'USTAD') =>
      booking.agreement?.acceptances
        .find((acceptance) => acceptance.party === party)
        ?.acceptedAt.toISOString() ?? null;
    const payerAcceptedAt = acceptedAt('PAYER');
    const pending = booking.cancellations[0] ?? null;
    return {
      ...toBookingSummary(booking, lookups),
      requestId: booking.requestId,
      myRole: role,
      periods: booking.periods.map((period) => {
        const invoice = byPeriod.get(period.id);
        return {
          id: period.id,
          sequence: period.sequence,
          startsOn: toIsoDate(period.startsOn),
          endsOn: toIsoDate(period.endsOn),
          sessionCount: period.sessionCount,
          priceMinor: period.priceMinor,
          currency: period.currency,
          status: period.status,
          invoice: invoice
            ? {
                id: invoice.id,
                number: invoice.number,
                status: invoice.status,
                totalMinor: invoice.totalMinor,
                discountMinor: invoice.discountMinor,
                dueAt: invoice.dueAt.toISOString(),
              }
            : null,
        };
      }),
      agreement: booking.agreement
        ? {
            id: booking.agreement.id,
            version: booking.agreement.templateVersion,
            payerAcceptedAt,
            ustadAcceptedAt: acceptedAt('USTAD'),
          }
        : null,
      sessions: {
        tentative: stats.tentative,
        upcoming: stats.upcoming,
        completed: stats.completed,
        missed: stats.missed,
        cancelled: stats.cancelled,
        nextStartsAt: stats.nextStartsAt?.toISOString() ?? null,
      },
      pendingCancellation: pending
        ? {
            id: pending.id,
            status: pending.status,
            reasonCategory: pending.reasonCategory,
            createdAt: pending.createdAt.toISOString(),
          }
        : null,
      nextAction: role === 'PAYER' ? nextAction(booking, payerAcceptedAt, byPeriod) : null,
      cancelReason: booking.cancelReason,
    };
  }

  private async requestPage(
    where: Prisma.BookingRequestWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<Page<BookingRequestView>> {
    const page = toPage(await this.repository.listRequests(where, cursor, limit), limit);
    return { items: await this.views.requests(page.items), nextCursor: page.nextCursor };
  }

  private async bookingPage(
    where: Prisma.BookingWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<Page<BookingSummaryView>> {
    const page = toPage(await this.repository.listBookings(where, cursor, limit), limit);
    return { items: await this.views.bookings(page.items), nextCursor: page.nextCursor };
  }
}

/** The payer's next step: accept the agreement, then pay the open period's invoice. */
function nextAction(
  booking: BookingWithRelations,
  payerAcceptedAt: string | null,
  invoices: ReadonlyMap<string, InvoiceSummary>,
): BookingDetailView['nextAction'] {
  if (booking.status !== 'AWAITING_PAYMENT' && booking.status !== 'CONFIRMED') {
    return null;
  }
  if (booking.status === 'AWAITING_PAYMENT' && !payerAcceptedAt) {
    return 'ACCEPT_AGREEMENT';
  }
  const open = booking.periods.find((period) => period.status === 'PENDING_PAYMENT');
  const invoice = open ? invoices.get(open.id) : undefined;
  if (invoice?.status === 'UNPAID' || invoice?.status === 'OVERDUE') {
    return 'PAY';
  }
  if (invoice?.status === 'PENDING_VERIFICATION') {
    return 'AWAIT_VERIFICATION';
  }
  return null;
}
