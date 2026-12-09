import type { InvoiceStatus } from '../../../generated/prisma/enums.js';

/** Invoices a payer may submit a payment proof for. */
export const PAYABLE_STATUSES: readonly InvoiceStatus[] = ['UNPAID', 'OVERDUE'];

/** Invoices that may still be voided (no money involved). */
export const VOIDABLE_STATUSES: readonly InvoiceStatus[] = ['UNPAID', 'OVERDUE'];

/** Invoices money can be refunded from. */
export const REFUNDABLE_STATUSES: readonly InvoiceStatus[] = ['PAID', 'PARTIALLY_REFUNDED'];

/** Status after a refund is paid. */
export function statusAfterRefund(totalMinor: number, refundedMinor: number): InvoiceStatus {
  if (refundedMinor <= 0) {
    return 'PAID';
  }
  return refundedMinor >= totalMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
}

/** What can still be refunded, given refunds already paid and refunds awaiting payment. */
export function refundableMinor(
  totalMinor: number,
  refundedMinor: number,
  pendingRefundsMinor: number,
): number {
  return Math.max(0, totalMinor - refundedMinor - pendingRefundsMinor);
}

/** Money figures of an invoice that limit what can go back to the payer. */
export interface ReturnableInvoice {
  readonly totalMinor: number;
  readonly refundedMinor: number;
  readonly creditAppliedMinor: number;
  readonly creditReturnedMinor: number;
}

/**
 * Value that can still go back to the payer, as cash or credit: the total
 * minus cash refunds, credit already returned and refunds awaiting payment.
 */
export function returnableMinor(invoice: ReturnableInvoice, pendingRefundsMinor: number): number {
  return Math.max(
    0,
    invoice.totalMinor - invoice.refundedMinor - invoice.creditReturnedMinor - pendingRefundsMinor,
  );
}

/**
 * Cash that can still be refunded: only what was paid in cash (not with
 * class credit) can go back as cash, and never more than is returnable.
 */
export function cashRefundableMinor(
  invoice: ReturnableInvoice,
  pendingRefundsMinor: number,
): number {
  const cashPaid = invoice.totalMinor - invoice.creditAppliedMinor;
  return Math.max(
    0,
    Math.min(
      cashPaid - invoice.refundedMinor - pendingRefundsMinor,
      returnableMinor(invoice, pendingRefundsMinor),
    ),
  );
}
