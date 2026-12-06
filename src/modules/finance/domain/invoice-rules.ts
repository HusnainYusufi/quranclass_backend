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
