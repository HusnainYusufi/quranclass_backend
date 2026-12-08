import type {
  CommissionRule,
  Coupon,
  Invoice,
  Payment,
  PaymentAccount,
  Refund,
  TeacherEarning,
} from '../../../generated/prisma/client.js';
import type { InvoiceSummary } from '../finance.facade.js';
import type {
  CommissionRuleView,
  CouponView,
  EarningView,
  InvoiceView,
  PaymentAccountView,
  PaymentView,
  RefundView,
} from '../finance.contracts.js';

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toPaymentAccountView(account: PaymentAccount): PaymentAccountView {
  return {
    id: account.id,
    method: account.method,
    title: account.title,
    accountName: account.accountName,
    accountNumber: account.accountNumber,
    iban: account.iban,
    bankName: account.bankName,
    instructions: account.instructions,
    instructionsUr: account.instructionsUr,
    active: account.active,
    sortOrder: account.sortOrder,
  };
}

export function toInvoiceSummary(invoice: Invoice): InvoiceSummary {
  return {
    id: invoice.id,
    number: invoice.number,
    payerId: invoice.payerId,
    bookingId: invoice.bookingId,
    periodId: invoice.periodId,
    subtotalMinor: invoice.subtotalMinor,
    discountMinor: invoice.discountMinor,
    totalMinor: invoice.totalMinor,
    refundedMinor: invoice.refundedMinor,
    creditAppliedMinor: invoice.creditAppliedMinor,
    creditReturnedMinor: invoice.creditReturnedMinor,
    currency: invoice.currency,
    status: invoice.status,
    dueAt: invoice.dueAt,
    paidAt: invoice.paidAt,
  };
}

/** What the payer still has to transfer for an invoice they can pay. */
export function amountDue(
  invoice: Pick<Invoice, 'status' | 'totalMinor' | 'creditAppliedMinor'>,
): number {
  if (
    invoice.status !== 'UNPAID' &&
    invoice.status !== 'OVERDUE' &&
    invoice.status !== 'PENDING_VERIFICATION'
  ) {
    return 0;
  }
  return Math.max(0, invoice.totalMinor - invoice.creditAppliedMinor);
}

export function toInvoiceView(
  invoice: Invoice & { coupon?: { code: string } | null },
  teacherName: string | null = null,
): InvoiceView {
  return {
    id: invoice.id,
    number: invoice.number,
    payerId: invoice.payerId,
    bookingId: invoice.bookingId,
    periodId: invoice.periodId,
    teacherId: invoice.teacherId,
    teacherName,
    description: invoice.description,
    subtotalMinor: invoice.subtotalMinor,
    discountMinor: invoice.discountMinor,
    totalMinor: invoice.totalMinor,
    refundedMinor: invoice.refundedMinor,
    creditAppliedMinor: invoice.creditAppliedMinor,
    creditReturnedMinor: invoice.creditReturnedMinor,
    amountDueMinor: amountDue(invoice),
    currency: invoice.currency,
    couponCode: invoice.coupon?.code ?? null,
    status: invoice.status,
    dueAt: invoice.dueAt.toISOString(),
    paidAt: iso(invoice.paidAt),
    voidedAt: iso(invoice.voidedAt),
    createdAt: invoice.createdAt.toISOString(),
  };
}

export function toPaymentView(payment: Payment): PaymentView {
  return {
    id: payment.id,
    invoiceId: payment.invoiceId,
    method: payment.method,
    transactionRef: payment.transactionRef,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    paidAt: payment.paidAt.toISOString(),
    status: payment.status,
    payerNote: payment.payerNote,
    rejectionReason: payment.rejectionReason,
    verifiedAt: iso(payment.verifiedAt),
    paymentAccountId: payment.paymentAccountId,
    createdAt: payment.createdAt.toISOString(),
  };
}

export function toCouponView(coupon: Coupon): CouponView {
  return {
    id: coupon.id,
    code: coupon.code,
    description: coupon.description,
    kind: coupon.kind,
    percentBasisPoints: coupon.percentBasisPoints,
    amountMinor: coupon.amountMinor,
    currency: coupon.currency,
    bookingTypes: coupon.bookingTypes,
    maxRedemptions: coupon.maxRedemptions,
    perUserLimit: coupon.perUserLimit,
    redeemedCount: coupon.redeemedCount,
    validFrom: iso(coupon.validFrom),
    validUntil: iso(coupon.validUntil),
    active: coupon.active,
    createdAt: coupon.createdAt.toISOString(),
  };
}

export function toCommissionRuleView(rule: CommissionRule): CommissionRuleView {
  return {
    id: rule.id,
    scope: rule.scope,
    teacherId: rule.teacherId,
    packageId: rule.packageId,
    rank: rule.rank,
    basisPoints: rule.basisPoints,
    active: rule.active,
    note: rule.note,
    createdAt: rule.createdAt.toISOString(),
  };
}

export function toEarningView(earning: TeacherEarning): EarningView {
  return {
    id: earning.id,
    kind: earning.kind,
    sessionId: earning.sessionId,
    bookingId: earning.bookingId,
    adjustmentId: earning.adjustmentId,
    grossMinor: earning.grossMinor,
    commissionBasisPoints: earning.commissionBasisPoints,
    commissionMinor: earning.commissionMinor,
    netMinor: earning.netMinor,
    currency: earning.currency,
    status: earning.status,
    availableAt: earning.availableAt.toISOString(),
    payoutId: earning.payoutId,
    createdAt: earning.createdAt.toISOString(),
  };
}

export function toRefundView(
  refund: Refund & { invoice: { number: string; payerId: string } },
): RefundView {
  return {
    id: refund.id,
    invoiceId: refund.invoiceId,
    invoiceNumber: refund.invoice.number,
    payerId: refund.invoice.payerId,
    cancellationRequestId: refund.cancellationRequestId,
    amountMinor: refund.amountMinor,
    currency: refund.currency,
    reason: refund.reason,
    status: refund.status,
    method: refund.method,
    reference: refund.reference,
    paidAt: iso(refund.paidAt),
    paidFromAccountId: refund.paidFromAccountId,
    deliveredMinor: refund.deliveredMinor,
    createdAt: refund.createdAt.toISOString(),
  };
}
