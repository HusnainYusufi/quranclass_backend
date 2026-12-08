import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { ForbiddenError, InvalidStateError } from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import type { Agreement, AgreementAcceptance, Booking } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade } from '../../finance/index.js';
import type { AgreementView, AutoRenewBody, BookingDetailView } from '../booking.contracts.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { BookingQueries } from './booking.queries.js';
import { BookingLifecycle } from './lifecycle.service.js';
import { BookingParties, bookingNotFound, type PartyRole } from './parties.js';
import { BookingReservations } from './reservations.service.js';

/** The booking agreement (PRD §8, AC-11) and the payer's renewal switch. */
@Injectable()
export class AgreementUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
    private readonly lifecycle: BookingLifecycle,
    private readonly queries: BookingQueries,
    private readonly classes: ClassesFacade,
    private readonly finance: FinanceFacade,
    private readonly reservations: BookingReservations,
    private readonly events: EventBus,
  ) {}

  async get(actor: Actor, bookingId: string): Promise<AgreementView> {
    const booking = await this.loadBooking(bookingId);
    const role = await this.parties.requireRole(actor, booking, bookingNotFound);
    const agreement = await this.repository.findAgreementByBooking(bookingId);
    if (!agreement) {
      throw new InvalidStateError('agreement-missing', 'This booking has no agreement yet.');
    }
    return toAgreementView(agreement, role);
  }

  /** The payer accepts; the booking confirms if the first period is already paid. */
  async accept(actor: Actor, bookingId: string, client: ClientMeta): Promise<AgreementView> {
    const booking = await this.loadBooking(bookingId);
    const role = await this.parties.requireRole(actor, booking, bookingNotFound);
    if (role !== 'PAYER') {
      throw new ForbiddenError(
        'only-payer-accepts',
        'Only the person paying accepts the agreement.',
      );
    }
    const agreement = await this.repository.findAgreementByBooking(bookingId);
    if (!agreement) {
      throw new InvalidStateError('agreement-missing', 'This booking has no agreement yet.');
    }
    const accepted = agreement.acceptances.some((acceptance) => acceptance.party === 'PAYER');
    if (!accepted && booking.status !== 'AWAITING_PAYMENT') {
      throw new InvalidStateError('booking-not-awaiting-acceptance', 'This booking is closed.', {
        status: booking.status,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, bookingId);
      const created = await this.repository.accept(tx, {
        agreementId: agreement.id,
        userId: actor.userId,
        party: 'PAYER',
        version: agreement.templateVersion,
        ipAddress: client.ipAddress,
        userAgent: client.userAgent,
      });
      if (created) {
        await this.lifecycle.record(tx, actor.userId, 'agreement.accepted', bookingId, {
          agreementId: agreement.id,
          version: agreement.templateVersion,
          party: 'PAYER',
        });
      }
      await this.lifecycle.tryConfirm(tx, bookingId, actor.userId);
    });
    const updated = await this.repository.findAgreementByBooking(bookingId);
    if (!updated) {
      throw bookingNotFound();
    }
    return toAgreementView(updated, role);
  }

  /**
   * The payer turns monthly renewal on or off. Turning it off also withdraws
   * a renewal that is issued but not paid or being paid.
   */
  async setAutoRenew(
    actor: Actor,
    bookingId: string,
    body: AutoRenewBody,
  ): Promise<BookingDetailView> {
    const booking = await this.loadBooking(bookingId);
    const role = await this.parties.requireRole(actor, booking, bookingNotFound);
    if (role !== 'PAYER') {
      throw new ForbiddenError('only-payer-renews', 'Only the person paying controls renewal.');
    }
    if (booking.type !== 'MONTHLY') {
      throw new InvalidStateError('not-monthly', 'Only monthly bookings renew.');
    }
    if (booking.status !== 'AWAITING_PAYMENT' && booking.status !== 'CONFIRMED') {
      throw new InvalidStateError('booking-not-active', 'This booking has ended.', {
        status: booking.status,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, bookingId);
      const changed = await this.repository.updateBookingIfStatus(
        tx,
        bookingId,
        ['AWAITING_PAYMENT', 'CONFIRMED'],
        { autoRenew: body.enabled },
      );
      if (!changed) {
        throw new InvalidStateError('booking-not-active', 'This booking has ended.');
      }
      let withdrawn = false;
      if (!body.enabled) {
        withdrawn = await this.withdrawUnpaidRenewal(tx, bookingId);
      }
      await this.lifecycle.record(tx, actor.userId, 'booking.auto_renew_set', bookingId, {
        enabled: body.enabled,
        renewalWithdrawn: withdrawn,
      });
      // Hold next period's weekly times only while the booking renews (PRD §8).
      await this.reservations.refresh(tx, bookingId);
      if (!body.enabled && booking.autoRenew) {
        await this.announceRenewalOff(tx, booking);
      }
      if (!body.enabled) {
        await this.lifecycle.maybeComplete(tx, bookingId);
      }
    });
    return this.queries.detail(actor, bookingId);
  }

  /** Tells the Ustad and the learner that the payer turned renewal off. */
  private async announceRenewalOff(tx: Tx, booking: Booking): Promise<void> {
    const remaining = await this.classes.upcomingSessionsBetween(
      { bookingId: booking.id },
      new Date(),
      new Date(Date.now() + 366 * 86_400_000),
      { tx },
    );
    await this.events.publish(tx, 'booking.renewal_stopped', {
      bookingId: booking.id,
      payerId: booking.payerId,
      teacherId: booking.teacherId,
      studentId: booking.studentId,
      reason: 'payer-turned-off',
      lastClassAt: remaining.at(-1)?.startsAt.toISOString() ?? null,
    });
  }

  private async withdrawUnpaidRenewal(tx: Tx, bookingId: string): Promise<boolean> {
    const booking = await this.repository.findBooking(bookingId, tx);
    const period = await this.repository.latestPeriod(bookingId, tx);
    if (
      booking?.status !== 'CONFIRMED' ||
      !booking.holdExpiresAt ||
      period?.status !== 'PENDING_PAYMENT' ||
      period.sequence === 1
    ) {
      return false;
    }
    const invoice = await this.finance.findInvoiceForPeriod(period.id, tx);
    if (invoice && invoice.status !== 'UNPAID' && invoice.status !== 'OVERDUE') {
      // Being paid: let it complete; renewal stops after this period.
      return false;
    }
    await this.repository.updatePeriodIfStatus(tx, period.id, ['PENDING_PAYMENT'], 'CANCELLED');
    await this.classes.releaseTentative(tx, bookingId, 'Renewal turned off');
    if (invoice) {
      await this.finance.voidInvoice(tx, invoice.id, 'Renewal turned off');
    }
    await this.repository.updateBookingIfStatus(tx, bookingId, ['CONFIRMED'], {
      holdExpiresAt: null,
    });
    return true;
  }

  private async loadBooking(bookingId: string): Promise<Booking> {
    const booking = await this.repository.findBooking(bookingId);
    if (!booking) {
      throw bookingNotFound();
    }
    return booking;
  }
}

function toAgreementView(
  agreement: Agreement & { acceptances: AgreementAcceptance[] },
  role: PartyRole,
): AgreementView {
  const terms =
    agreement.terms && typeof agreement.terms === 'object' && !Array.isArray(agreement.terms)
      ? (agreement.terms as Record<string, unknown>)
      : {};
  return {
    id: agreement.id,
    bookingId: agreement.bookingId,
    version: agreement.templateVersion,
    terms,
    acceptances: agreement.acceptances.map((acceptance) => ({
      party: acceptance.party,
      userId: acceptance.userId,
      acceptedAt: acceptance.acceptedAt.toISOString(),
    })),
    needsMyAcceptance:
      role === 'PAYER' && !agreement.acceptances.some((acceptance) => acceptance.party === 'PAYER'),
    createdAt: agreement.createdAt.toISOString(),
  };
}
