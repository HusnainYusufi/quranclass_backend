import { Injectable } from '@nestjs/common';
import type { BookingType, InvoiceStatus } from '../../generated/prisma/client.js';
import type { Tx } from '../../infrastructure/prisma/prisma.service.js';
import { CouponService } from './application/coupon.service.js';
import { CreditsService, type NewCredit } from './application/credits.service.js';
import { EarningsService } from './application/earnings.service.js';
import { InvoiceService } from './application/invoice.service.js';
import { RefundsUseCases } from './application/refunds.use-cases.js';

export interface InvoiceSummary {
  readonly id: string;
  readonly number: string;
  readonly payerId: string;
  readonly bookingId: string | null;
  readonly periodId: string | null;
  readonly subtotalMinor: number;
  readonly discountMinor: number;
  readonly totalMinor: number;
  /** Cash refunds paid. */
  readonly refundedMinor: number;
  /** Class credit the payer used towards this invoice. */
  readonly creditAppliedMinor: number;
  /** Value returned to the payer as class credit. */
  readonly creditReturnedMinor: number;
  readonly currency: string;
  readonly status: InvoiceStatus;
  readonly dueAt: Date;
  readonly paidAt: Date | null;
}

export type { NewCredit } from './application/credits.service.js';

export interface CouponQuote {
  readonly couponId: string;
  readonly code: string;
  readonly discountMinor: number;
}

export interface NewInvoice {
  readonly payerId: string;
  readonly bookingId: string | null;
  readonly periodId: string | null;
  readonly teacherId: string | null;
  readonly description: string;
  readonly subtotalMinor: number;
  readonly currency: string;
  readonly couponCode: string | null;
  readonly bookingType: BookingType | null;
  readonly dueAt: Date;
}

export interface NewEarning {
  readonly sessionId: string;
  readonly teacherId: string;
  readonly bookingId: string;
  readonly packageId: string;
  /** The session's share of the list price (before discounts). Commission applies to it. */
  readonly grossMinor: number;
  /** The session's share of what the payer actually paid; the ledger releases this from deferred revenue. */
  readonly paidMinor: number;
  readonly currency: string;
}

/**
 * The finance module's API (PRD §9, §20). Invoices are created by booking;
 * payment verification, the ledger, earnings and payouts stay inside finance.
 */
@Injectable()
export class FinanceFacade {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly coupons: CouponService,
    private readonly earnings: EarningsService,
    private readonly refunds: RefundsUseCases,
    private readonly credits: CreditsService,
  ) {}

  /**
   * Checks a coupon for a user, booking type and subtotal, without redeeming
   * it. Throws InvalidInputError('coupon-invalid', { reason }) when unusable.
   */
  quoteCoupon(
    code: string,
    userId: string,
    bookingType: BookingType,
    subtotalMinor: number,
  ): Promise<CouponQuote> {
    return this.coupons.quote({ code, userId, bookingType, subtotalMinor, currency: 'PKR' });
  }

  /**
   * Creates an invoice in the caller's transaction, redeeming the coupon if
   * any, and emits invoice.created. A zero total (free trial, full discount)
   * is created PAID at once and emits invoice.paid with paymentId null.
   */
  createInvoice(tx: Tx, input: NewInvoice): Promise<InvoiceSummary> {
    return this.invoices.create(tx, input);
  }

  findInvoice(invoiceId: string, tx?: Tx): Promise<InvoiceSummary | null> {
    return this.invoices.findSummary(invoiceId, tx);
  }

  /** The invoice of a booking period, if any. */
  findInvoiceForPeriod(periodId: string, tx?: Tx): Promise<InvoiceSummary | null> {
    return this.invoices.findForPeriod(periodId, tx);
  }

  /** Voids an UNPAID or OVERDUE invoice (hold expired, booking cancelled). Idempotent. */
  voidInvoice(tx: Tx, invoiceId: string, reason: string): Promise<void> {
    return this.invoices.void(tx, invoiceId, reason);
  }

  /**
   * Records the Ustad's earning for a completed session and posts its ledger
   * journal. Idempotent per session.
   */
  recordEarning(tx: Tx, input: NewEarning): Promise<void> {
    return this.earnings.record(tx, input);
  }

  /** Reverses a session's earning that has not been paid out (for example after a dispute). */
  reverseEarning(tx: Tx, sessionId: string, reason: string): Promise<void> {
    return this.earnings.reverse(tx, sessionId, reason);
  }

  /** Paid and refunded totals of a booking's invoices, for refund calculations. */
  bookingInvoices(bookingId: string, tx?: Tx): Promise<InvoiceSummary[]> {
    return this.invoices.forBooking(bookingId, tx);
  }

  /** Creates a PENDING refund for an approved cancellation. Returns its ID. */
  createRefund(
    tx: Tx,
    input: {
      invoiceId: string;
      cancellationRequestId: string | null;
      amountMinor: number;
      reason: string;
      createdById: string;
    },
  ): Promise<string> {
    return this.refunds.create(tx, input);
  }

  /**
   * Returns value from a paid invoice to the payer as class credit (PRD §20),
   * in the caller's transaction: a cancellation, a class the Ustad missed,
   * classes that lapsed before a late verification. Idempotent per
   * `referenceKey`; returns the credit entry ID, or null when already issued.
   */
  issueCredit(tx: Tx, input: NewCredit): Promise<string | null> {
    return this.credits.issue(tx, input);
  }

  /** The payer's class credit balance. */
  creditBalance(payerId: string, tx?: Tx): Promise<number> {
    return this.credits.balance(payerId, tx);
  }
}
