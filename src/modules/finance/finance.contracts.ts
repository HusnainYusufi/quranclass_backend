import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import {
  AdjustmentKind,
  AdjustmentStatus,
  BookingType,
  CommissionScope,
  CouponKind,
  CreditEntryKind,
  DisputeResolution,
  DisputeStatus,
  EarningKind,
  EarningStatus,
  InvoiceStatus,
  JournalKind,
  LedgerAccount,
  PaymentMethod,
  PaymentStatus,
  PayoutStatus,
  RefundStatus,
  TeacherRank,
} from '../../generated/prisma/enums.js';

const minor = z.int().min(0).max(1_000_000_000);
const positiveMinor = z.int().min(1).max(1_000_000_000);
const basisPoints = z.int().min(0).max(10_000);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const reasonSchema = z.string().trim().min(3).max(1000);
const dateTimeInput = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const dateTime = z.iso.datetime();
/** Admin list search: names, emails, phones and references (PRD §18 searchable tables). */
const searchQuery = z.string().trim().min(2).max(100).optional();

// ── Payment accounts (where payers send money) ─────────────────────────────

export const paymentAccountSchema = z.object({
  id: z.uuid(),
  method: z.enum(PaymentMethod),
  title: z.string(),
  accountName: z.string(),
  accountNumber: z.string(),
  iban: z.string().nullable(),
  bankName: z.string().nullable(),
  instructions: z.string().nullable(),
  instructionsUr: z.string().nullable(),
  active: z.boolean(),
  sortOrder: z.int(),
});
export type PaymentAccountView = z.infer<typeof paymentAccountSchema>;

export const createPaymentAccountSchema = z.strictObject({
  method: z.enum(PaymentMethod),
  title: text(120),
  accountName: text(120),
  accountNumber: text(64),
  iban: text(34).optional(),
  bankName: text(120).optional(),
  instructions: optionalText(2000),
  instructionsUr: optionalText(2000),
  active: z.boolean().default(true),
  sortOrder: z.int().min(0).max(1000).default(0),
});
export type CreatePaymentAccountBody = z.infer<typeof createPaymentAccountSchema>;

export const updatePaymentAccountSchema = patchOf(createPaymentAccountSchema)
  .extend({
    /** `null` clears the field. */
    iban: text(34).nullable().optional(),
    bankName: text(120).nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdatePaymentAccountBody = z.infer<typeof updatePaymentAccountSchema>;

// ── Invoices ───────────────────────────────────────────────────────────────

export const paymentSchema = z.object({
  id: z.uuid(),
  invoiceId: z.uuid(),
  method: z.enum(PaymentMethod),
  transactionRef: z.string(),
  amountMinor: z.int(),
  currency: z.string(),
  paidAt: dateTime,
  status: z.enum(PaymentStatus),
  payerNote: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  verifiedAt: dateTime.nullable(),
  /** The platform account the money was sent to (reconciliation). */
  paymentAccountId: z.uuid().nullable(),
  createdAt: dateTime,
});
export type PaymentView = z.infer<typeof paymentSchema>;

export const invoiceSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  payerId: z.uuid(),
  bookingId: z.uuid().nullable(),
  periodId: z.uuid().nullable(),
  teacherId: z.uuid().nullable(),
  /** The Ustad's display name; null when the invoice has no Ustad. */
  teacherName: z.string().nullable(),
  description: z.string(),
  subtotalMinor: z.int(),
  discountMinor: z.int(),
  totalMinor: z.int(),
  /** Cash refunds paid. */
  refundedMinor: z.int(),
  /** Class credit used towards this invoice. */
  creditAppliedMinor: z.int(),
  /** Value returned as class credit (cancellation, missed class). */
  creditReturnedMinor: z.int(),
  /** What the payer still has to transfer: total minus credit used, while payable. */
  amountDueMinor: z.int(),
  currency: z.string(),
  couponCode: z.string().nullable(),
  status: z.enum(InvoiceStatus),
  dueAt: dateTime,
  paidAt: dateTime.nullable(),
  voidedAt: dateTime.nullable(),
  createdAt: dateTime,
});
export type InvoiceView = z.infer<typeof invoiceSchema>;

export const invoiceDetailSchema = invoiceSchema.extend({ payments: z.array(paymentSchema) });
export type InvoiceDetailView = z.infer<typeof invoiceDetailSchema>;

export const invoicePageSchema = pageSchema(invoiceSchema);

export const invoiceListQuerySchema = pageQuerySchema.extend({
  status: z.enum(InvoiceStatus).optional(),
});
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;

export const adminInvoiceListQuerySchema = invoiceListQuerySchema.extend({
  payerId: z.uuid().optional(),
  bookingId: z.uuid().optional(),
  /** Invoice number, or the payer's name, email or phone. */
  q: searchQuery,
});
export type AdminInvoiceListQuery = z.infer<typeof adminInvoiceListQuerySchema>;

// ── Payments ───────────────────────────────────────────────────────────────

export const submitProofSchema = z.strictObject({
  invoiceId: z.uuid(),
  method: z.enum(PaymentMethod),
  transactionRef: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[\w./-]+$/, 'Use the transaction ID exactly as the bank or wallet shows it.'),
  amountMinor: positiveMinor,
  paidAt: dateTimeInput,
  proofFileId: z.uuid(),
  note: optionalText(1000),
  /** The platform account the payer sent the money to. */
  paymentAccountId: z.uuid().optional(),
});
export type SubmitProofBody = z.infer<typeof submitProofSchema>;

export const paymentPageSchema = pageSchema(paymentSchema);

export const paymentListQuerySchema = pageQuerySchema.extend({
  status: z.enum(PaymentStatus).optional(),
});
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

export const adminPaymentListQuerySchema = paymentListQuerySchema.extend({
  /** Transaction reference, invoice number, or the payer's name, email or phone. */
  q: searchQuery,
});
export type AdminPaymentListQuery = z.infer<typeof adminPaymentListQuerySchema>;

export const adminPaymentSchema = paymentSchema.extend({
  payerId: z.uuid(),
  payer: z.object({
    fullName: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  invoice: z.object({
    id: z.uuid(),
    number: z.string(),
    totalMinor: z.int(),
    /** What the payment must cover: the total less class credit used. */
    amountDueMinor: z.int(),
    currency: z.string(),
    status: z.enum(InvoiceStatus),
  }),
  proofFileId: z.uuid(),
  /** Earlier payments whose proof file had the same SHA-256: check for reuse. */
  duplicateProofOf: z.array(z.uuid()),
  receivedAmountMinor: z.int().nullable(),
  statementRef: z.string().nullable(),
  verifiedById: z.uuid().nullable(),
});
export type AdminPaymentView = z.infer<typeof adminPaymentSchema>;

export const BOOKING_WARNINGS = ['booking-released', 'first-class-passed'] as const;

export const adminPaymentDetailSchema = adminPaymentSchema.extend({
  /** Presigned, valid 5 minutes; every view is audited. Null while the file is being scanned. */
  proofUrl: z.url().nullable(),
  paymentAccount: z
    .object({ id: z.uuid(), title: z.string(), method: z.enum(PaymentMethod) })
    .nullable(),
  /** When staff were alerted that verification is overdue. */
  escalatedAt: dateTime.nullable(),
  /**
   * Set when verifying would not simply confirm classes: the booking period
   * was released or cancelled (the money then needs a refund or credit), or
   * the first class already started.
   */
  bookingWarning: z
    .object({
      code: z.enum(BOOKING_WARNINGS),
      bookingId: z.uuid(),
      bookingStatus: z.string(),
      periodStatus: z.string().nullable(),
      firstClassAt: dateTime.nullable(),
    })
    .nullable(),
});
export type AdminPaymentDetailView = z.infer<typeof adminPaymentDetailSchema>;

export const adminPaymentPageSchema = pageSchema(adminPaymentSchema);

export const verifyPaymentSchema = z.strictObject({
  receivedAmountMinor: positiveMinor,
  /** Bank statement line or wallet reference that shows the funds arrived (PRD §9). */
  statementRef: text(120),
  /** The account the money actually arrived in; defaults to the payer's choice. */
  paymentAccountId: z.uuid().optional(),
});
export type VerifyPaymentBody = z.infer<typeof verifyPaymentSchema>;

export const reasonBodySchema = z.strictObject({ reason: reasonSchema });
export type ReasonBody = z.infer<typeof reasonBodySchema>;

// ── Coupons ────────────────────────────────────────────────────────────────

export const couponSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  description: z.string().nullable(),
  kind: z.enum(CouponKind),
  percentBasisPoints: z.int().nullable(),
  amountMinor: z.int().nullable(),
  currency: z.string(),
  bookingTypes: z.array(z.enum(BookingType)),
  maxRedemptions: z.int().nullable(),
  perUserLimit: z.int(),
  redeemedCount: z.int(),
  validFrom: dateTime.nullable(),
  validUntil: dateTime.nullable(),
  active: z.boolean(),
  createdAt: dateTime,
});
export type CouponView = z.infer<typeof couponSchema>;
export const couponPageSchema = pageSchema(couponSchema);

const couponCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{3,32}$/, 'Use 3–32 letters, digits or dashes.');

const couponFields = {
  description: optionalText(500),
  bookingTypes: z
    .array(z.enum(BookingType))
    .max(5)
    .default([])
    .transform((types) => [...new Set(types)]),
  maxRedemptions: z.int().min(1).max(1_000_000).nullable().default(null),
  perUserLimit: z.int().min(1).max(100).default(1),
  validFrom: dateTimeInput.nullable().default(null),
  validUntil: dateTimeInput.nullable().default(null),
  active: z.boolean().default(true),
};

export const createCouponSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({
      code: couponCode,
      kind: z.literal('PERCENT'),
      percentBasisPoints: z.int().min(1).max(10_000),
      ...couponFields,
    }),
    z.strictObject({
      code: couponCode,
      kind: z.literal('FIXED'),
      amountMinor: positiveMinor,
      ...couponFields,
    }),
  ])
  .refine(
    (coupon) => !coupon.validFrom || !coupon.validUntil || coupon.validFrom < coupon.validUntil,
    { message: 'validUntil must be after validFrom.', path: ['validUntil'] },
  );
export type CreateCouponBody = z.infer<typeof createCouponSchema>;

export const updateCouponSchema = z
  .strictObject({
    description: optionalText(500),
    maxRedemptions: z.int().min(1).max(1_000_000).nullable().optional(),
    perUserLimit: z.int().min(1).max(100).optional(),
    validFrom: dateTimeInput.nullable().optional(),
    validUntil: dateTimeInput.nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateCouponBody = z.infer<typeof updateCouponSchema>;

// ── Commission rules ───────────────────────────────────────────────────────

export const commissionRuleSchema = z.object({
  id: z.uuid(),
  scope: z.enum(CommissionScope),
  teacherId: z.uuid().nullable(),
  packageId: z.uuid().nullable(),
  rank: z.enum(TeacherRank).nullable(),
  basisPoints: z.int(),
  active: z.boolean(),
  note: z.string().nullable(),
  createdAt: dateTime,
});
export type CommissionRuleView = z.infer<typeof commissionRuleSchema>;

export const commissionOverviewSchema = z.object({
  defaultBasisPoints: z.int(),
  rules: z.array(commissionRuleSchema),
});
export type CommissionOverview = z.infer<typeof commissionOverviewSchema>;

export const createCommissionRuleSchema = z
  .strictObject({
    scope: z.enum(CommissionScope),
    teacherId: z.uuid().optional(),
    packageId: z.uuid().optional(),
    rank: z.enum(TeacherRank).exclude(['NOT_QUALIFIED']).optional(),
    basisPoints,
    note: optionalText(500),
  })
  .superRefine((rule, context) => {
    const needs: Record<CommissionScope, ('teacherId' | 'packageId' | 'rank')[]> = {
      TEACHER_PACKAGE: ['teacherId', 'packageId'],
      TEACHER: ['teacherId'],
      RANK: ['rank'],
      PACKAGE: ['packageId'],
    };
    const required = new Set(needs[rule.scope]);
    for (const field of ['teacherId', 'packageId', 'rank'] as const) {
      const present = rule[field] !== undefined;
      if (required.has(field) && !present) {
        context.addIssue({ code: 'custom', path: [field], message: `Required for ${rule.scope}.` });
      }
      if (!required.has(field) && present) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: `Not allowed for ${rule.scope}.`,
        });
      }
    }
  });
export type CreateCommissionRuleBody = z.infer<typeof createCommissionRuleSchema>;

export const updateCommissionRuleSchema = z
  .strictObject({
    basisPoints: basisPoints.optional(),
    active: z.boolean().optional(),
    note: optionalText(500),
  })
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateCommissionRuleBody = z.infer<typeof updateCommissionRuleSchema>;

// ── Earnings and withdrawals (Ustad) ───────────────────────────────────────

export const earningsSummarySchema = z.object({
  currency: z.string(),
  pendingMinor: z.int(),
  availableMinor: z.int(),
  inPayoutMinor: z.int(),
  paidMinor: z.int(),
  /** Smallest withdrawal allowed (finance.minPayoutMinor). */
  minPayoutMinor: z.int(),
  /** When the next pending earning becomes available, if any. */
  nextAvailableAt: dateTime.nullable(),
  /** One withdrawal per settlement cycle (finance.settlementCycle). */
  settlementCycle: z.enum(['WEEKLY', 'MONTHLY']),
  currentCycleKey: z.string(),
  nextCycleStartsAt: dateTime,
  /** True when a withdrawal was already requested in the current cycle. */
  withdrawalThisCycle: z.boolean(),
});
export type EarningsSummary = z.infer<typeof earningsSummarySchema>;

export const earningSchema = z.object({
  id: z.uuid(),
  /** SESSION for a delivered class; ADJUSTMENT for an approved clawback (negative) or credit. */
  kind: z.enum(EarningKind),
  sessionId: z.uuid().nullable(),
  bookingId: z.uuid().nullable(),
  adjustmentId: z.uuid().nullable(),
  grossMinor: z.int(),
  commissionBasisPoints: z.int(),
  commissionMinor: z.int(),
  netMinor: z.int(),
  currency: z.string(),
  status: z.enum(EarningStatus),
  availableAt: dateTime,
  payoutId: z.uuid().nullable(),
  createdAt: dateTime,
});
export type EarningView = z.infer<typeof earningSchema>;
export const earningPageSchema = pageSchema(earningSchema);

export const earningListQuerySchema = pageQuerySchema.extend({
  status: z.enum(EarningStatus).optional(),
});
export type EarningListQuery = z.infer<typeof earningListQuerySchema>;

/**
 * A withdrawal takes the whole available balance. `amountMinor` must equal
 * the balance the Ustad saw, so a balance that changed meanwhile is refused
 * instead of paying out a surprise amount.
 */
export const requestWithdrawalSchema = z.strictObject({
  payoutAccountId: z.uuid(),
  amountMinor: positiveMinor,
});
export type RequestWithdrawalBody = z.infer<typeof requestWithdrawalSchema>;

export const payoutSchema = z.object({
  id: z.uuid(),
  teacherId: z.uuid(),
  amountMinor: z.int(),
  currency: z.string(),
  status: z.enum(PayoutStatus),
  earningsCount: z.int(),
  payoutAccount: z
    .object({
      id: z.uuid(),
      method: z.string(),
      accountTitle: z.string(),
      accountLast4: z.string(),
      bankName: z.string().nullable(),
    })
    .nullable(),
  rejectionReason: z.string().nullable(),
  decidedAt: dateTime.nullable(),
  paidAt: dateTime.nullable(),
  reference: z.string().nullable(),
  /** Finance attached proof of the transfer (open it with the proof endpoint). */
  hasProof: z.boolean(),
  /** Settlement cycle of the request, e.g. 2026-W50. */
  cycleKey: z.string().nullable(),
  paidFromAccountId: z.uuid().nullable(),
  createdAt: dateTime,
});
export type PayoutView = z.infer<typeof payoutSchema>;
export const payoutPageSchema = pageSchema(payoutSchema);

export const adminPayoutSchema = payoutSchema.extend({
  teacher: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
});
export type AdminPayoutView = z.infer<typeof adminPayoutSchema>;
export const adminPayoutPageSchema = pageSchema(adminPayoutSchema);

export const payoutListQuerySchema = pageQuerySchema.extend({
  status: z.enum(PayoutStatus).optional(),
});
export type PayoutListQuery = z.infer<typeof payoutListQuerySchema>;

export const adminPayoutListQuerySchema = payoutListQuerySchema.extend({
  teacherId: z.uuid().optional(),
  cycleKey: z.string().trim().max(10).optional(),
  /** Reference, or the Ustad's name, email or phone. */
  q: searchQuery,
});
export type AdminPayoutListQuery = z.infer<typeof adminPayoutListQuerySchema>;

export const markPayoutPaidSchema = z.strictObject({
  reference: text(120),
  proofFileId: z.uuid().optional(),
  /** The platform account the money was sent from. */
  paidFromAccountId: z.uuid().optional(),
});
export type MarkPayoutPaidBody = z.infer<typeof markPayoutPaidSchema>;

export const fileUrlSchema = z.object({
  url: z.url(),
  /** The link stops working after this time. */
  expiresAt: dateTime,
});
export type FileUrlView = z.infer<typeof fileUrlSchema>;

export const payoutBatchResultSchema = z.object({
  cycleKey: z.string(),
  approved: z.int(),
  /** Requests that changed meanwhile and were left alone. */
  skipped: z.int(),
});
export type PayoutBatchResult = z.infer<typeof payoutBatchResultSchema>;

// ── Refunds ────────────────────────────────────────────────────────────────

export const refundSchema = z.object({
  id: z.uuid(),
  invoiceId: z.uuid(),
  invoiceNumber: z.string(),
  payerId: z.uuid(),
  cancellationRequestId: z.uuid().nullable(),
  amountMinor: z.int(),
  currency: z.string(),
  reason: z.string(),
  status: z.enum(RefundStatus),
  method: z.enum(PaymentMethod).nullable(),
  reference: z.string().nullable(),
  paidAt: dateTime.nullable(),
  paidFromAccountId: z.uuid().nullable(),
  /** Share of the paid refund that covered classes already delivered (platform revenue absorbed it). */
  deliveredMinor: z.int().nullable(),
  createdAt: dateTime,
});
export type RefundView = z.infer<typeof refundSchema>;
export const refundPageSchema = pageSchema(refundSchema);

export const refundListQuerySchema = pageQuerySchema.extend({
  status: z.enum(RefundStatus).optional(),
  /** Invoice number, reference, or the payer's name, email or phone. */
  q: searchQuery,
});
export type RefundListQuery = z.infer<typeof refundListQuerySchema>;

export const createRefundSchema = z.strictObject({
  invoiceId: z.uuid(),
  amountMinor: positiveMinor,
  reason: reasonSchema,
});
export type CreateRefundBody = z.infer<typeof createRefundSchema>;

export const markRefundPaidSchema = z.strictObject({
  method: z.enum(PaymentMethod),
  reference: text(120),
  /** The platform account the money was sent from. */
  paidFromAccountId: z.uuid().optional(),
});
export type MarkRefundPaidBody = z.infer<typeof markRefundPaidSchema>;

// ── Ledger ─────────────────────────────────────────────────────────────────

export const journalSchema = z.object({
  id: z.uuid(),
  kind: z.enum(JournalKind),
  referenceType: z.string(),
  referenceId: z.uuid(),
  memo: z.string().nullable(),
  createdById: z.uuid().nullable(),
  createdAt: dateTime,
  entries: z.array(
    z.object({
      account: z.enum(LedgerAccount),
      teacherId: z.uuid().nullable(),
      /** Debit positive, credit negative. */
      amountMinor: z.int(),
      currency: z.string(),
    }),
  ),
});
export type JournalView = z.infer<typeof journalSchema>;
export const journalPageSchema = pageSchema(journalSchema);

export const journalListQuerySchema = pageQuerySchema.extend({
  kind: z.enum(JournalKind).optional(),
  referenceId: z.uuid().optional(),
});
export type JournalListQuery = z.infer<typeof journalListQuerySchema>;

export const trialBalanceSchema = z.object({
  currency: z.string(),
  accounts: z.array(
    z.object({
      account: z.enum(LedgerAccount),
      debitMinor: z.int(),
      creditMinor: z.int(),
      /** Debit positive, credit negative. */
      balanceMinor: z.int(),
    }),
  ),
  /** Always zero for a healthy ledger. */
  totalMinor: z.int(),
  teacherPayables: z.array(
    z.object({ teacherId: z.uuid(), displayName: z.string().nullable(), owedMinor: z.int() }),
  ),
});
export type TrialBalance = z.infer<typeof trialBalanceSchema>;

// ── Adjustments (maker-checker) ────────────────────────────────────────────

const adjustmentLineSchema = z.strictObject({
  account: z.enum(['PLATFORM_CASH', 'DEFERRED_REVENUE', 'PLATFORM_REVENUE', 'REFUNDS_PAYABLE']),
  /** Debit positive, credit negative. */
  amountMinor: z
    .int()
    .min(-1_000_000_000)
    .max(1_000_000_000)
    .refine((value) => value !== 0, 'A line must move money.'),
});

export const createAdjustmentSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.enum(['TEACHER_CLAWBACK', 'TEACHER_CREDIT']),
    teacherId: z.uuid(),
    amountMinor: positiveMinor,
    reason: reasonSchema,
  }),
  z.strictObject({
    kind: z.literal('PAYER_CREDIT'),
    payerId: z.uuid(),
    amountMinor: positiveMinor,
    reason: reasonSchema,
  }),
  z.strictObject({
    kind: z.literal('CORRECTION'),
    lines: z
      .array(adjustmentLineSchema)
      .min(2)
      .max(10)
      .refine(
        (lines) => lines.reduce((sum, line) => sum + line.amountMinor, 0) === 0,
        'Debits and credits must balance.',
      ),
    reason: reasonSchema,
  }),
]);
export type CreateAdjustmentBody = z.infer<typeof createAdjustmentSchema>;

export const adjustmentSchema = z.object({
  id: z.uuid(),
  kind: z.enum(AdjustmentKind),
  status: z.enum(AdjustmentStatus),
  teacher: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  payer: z.object({ id: z.uuid(), fullName: z.string() }).nullable(),
  amountMinor: z.int(),
  currency: z.string(),
  lines: z.array(z.object({ account: z.enum(LedgerAccount), amountMinor: z.int() })).nullable(),
  reason: z.string(),
  requestedById: z.uuid(),
  requestedByName: z.string().nullable(),
  decidedById: z.uuid().nullable(),
  decidedByName: z.string().nullable(),
  decidedAt: dateTime.nullable(),
  decisionNote: z.string().nullable(),
  journalId: z.uuid().nullable(),
  createdAt: dateTime,
});
export type AdjustmentView = z.infer<typeof adjustmentSchema>;
export const adjustmentPageSchema = pageSchema(adjustmentSchema);

export const adjustmentListQuerySchema = pageQuerySchema.extend({
  status: z.enum(AdjustmentStatus).optional(),
  teacherId: z.uuid().optional(),
  payerId: z.uuid().optional(),
});
export type AdjustmentListQuery = z.infer<typeof adjustmentListQuerySchema>;

export const approveAdjustmentSchema = z.strictObject({ note: optionalText(1000) });
export type ApproveAdjustmentBody = z.infer<typeof approveAdjustmentSchema>;

// ── Class credit ───────────────────────────────────────────────────────────

export const creditEntrySchema = z.object({
  id: z.uuid(),
  /** Positive adds credit, negative uses it. */
  amountMinor: z.int(),
  currency: z.string(),
  kind: z.enum(CreditEntryKind),
  invoiceId: z.uuid().nullable(),
  invoiceNumber: z.string().nullable(),
  sessionId: z.uuid().nullable(),
  note: z.string().nullable(),
  createdAt: dateTime,
});
export type CreditEntryView = z.infer<typeof creditEntrySchema>;

export const creditAccountSchema = z.object({
  payerId: z.uuid(),
  currency: z.string(),
  balanceMinor: z.int(),
  items: z.array(creditEntrySchema),
  nextCursor: z.string().nullable(),
});
export type CreditAccountView = z.infer<typeof creditAccountSchema>;

export const creditListQuerySchema = pageQuerySchema;
export type CreditListQuery = z.infer<typeof creditListQuerySchema>;

export const adminCreditListQuerySchema = pageQuerySchema.extend({ payerId: z.uuid() });
export type AdminCreditListQuery = z.infer<typeof adminCreditListQuerySchema>;

// ── Disputes ───────────────────────────────────────────────────────────────

export const disputeSchema = z.object({
  id: z.uuid(),
  invoiceId: z.uuid(),
  invoiceNumber: z.string(),
  payerId: z.uuid(),
  payerName: z.string().nullable(),
  paymentId: z.uuid().nullable(),
  status: z.enum(DisputeStatus),
  reason: z.string(),
  previousStatus: z.enum(InvoiceStatus),
  /** Ustad earnings of the booking held while the dispute is open. */
  heldEarnings: z.int(),
  resolution: z.enum(DisputeResolution).nullable(),
  resolutionNote: z.string().nullable(),
  resolvedAt: dateTime.nullable(),
  refundId: z.uuid().nullable(),
  amountMinor: z.int(),
  currency: z.string(),
  createdAt: dateTime,
});
export type DisputeView = z.infer<typeof disputeSchema>;
export const disputePageSchema = pageSchema(disputeSchema);

export const disputeListQuerySchema = pageQuerySchema.extend({
  status: z.enum(DisputeStatus).optional(),
});
export type DisputeListQuery = z.infer<typeof disputeListQuerySchema>;

export const openDisputeSchema = z.strictObject({
  invoiceId: z.uuid(),
  paymentId: z.uuid().optional(),
  reason: reasonSchema,
});
export type OpenDisputeBody = z.infer<typeof openDisputeSchema>;

export const resolveDisputeSchema = z
  .strictObject({
    resolution: z.enum(DisputeResolution),
    note: reasonSchema,
    /** REFUND and CREDIT: how much goes back (at most what can still be returned). */
    amountMinor: positiveMinor.optional(),
  })
  .refine((body) => body.resolution === 'NO_ACTION' || body.amountMinor !== undefined, {
    message: 'Give the amount to return.',
    path: ['amountMinor'],
  });
export type ResolveDisputeBody = z.infer<typeof resolveDisputeSchema>;

// ── Paid after release (unapplied money) ───────────────────────────────────

export const unappliedPaymentSchema = z.object({
  invoiceId: z.uuid(),
  invoiceNumber: z.string(),
  payerId: z.uuid(),
  payerName: z.string().nullable(),
  bookingId: z.uuid(),
  bookingStatus: z.string(),
  periodStatus: z.string(),
  paidAt: dateTime.nullable(),
  totalMinor: z.int(),
  /** Paid value not yet refunded, credited or waiting in a pending refund. */
  unappliedMinor: z.int(),
  pendingRefundMinor: z.int(),
  currency: z.string(),
});
export type UnappliedPaymentView = z.infer<typeof unappliedPaymentSchema>;
export const unappliedPaymentPageSchema = pageSchema(unappliedPaymentSchema);

export const settleUnappliedSchema = z.strictObject({
  outcome: z.enum(['REFUND', 'CREDIT']),
  note: reasonSchema,
});
export type SettleUnappliedBody = z.infer<typeof settleUnappliedSchema>;

// ── Reconciliation ─────────────────────────────────────────────────────────

const rangeQuery = {
  /** Calendar dates in the platform time zone (Asia/Karachi), inclusive. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
};

export const reconciliationQuerySchema = z.strictObject({
  ...rangeQuery,
  paymentAccountId: z.uuid().optional(),
});
export type ReconciliationQuery = z.infer<typeof reconciliationQuerySchema>;

export const reconciliationLineSchema = z.object({
  type: z.enum(['PAYMENT', 'REFUND', 'PAYOUT']),
  id: z.uuid(),
  at: dateTime,
  /** Positive money in, negative money out. */
  amountMinor: z.int(),
  currency: z.string(),
  method: z.string().nullable(),
  /** Bank or wallet reference to match against the account statement. */
  reference: z.string().nullable(),
  counterparty: z.string().nullable(),
  documentNumber: z.string().nullable(),
  paymentAccountId: z.uuid().nullable(),
});
export type ReconciliationLine = z.infer<typeof reconciliationLineSchema>;

export const reconciliationSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  timeZone: z.string(),
  accounts: z.array(
    z.object({
      /** Null groups money recorded without an account: these lines are unmatched. */
      paymentAccountId: z.uuid().nullable(),
      title: z.string().nullable(),
      method: z.string().nullable(),
      inMinor: z.int(),
      outMinor: z.int(),
      netMinor: z.int(),
      lineCount: z.int(),
    }),
  ),
  lines: z.array(reconciliationLineSchema),
  /** True when more lines exist than were returned (narrow the range). */
  truncated: z.boolean(),
});
export type ReconciliationView = z.infer<typeof reconciliationSchema>;

// ── Statements ─────────────────────────────────────────────────────────────

export const statementQuerySchema = z.strictObject(rangeQuery);
export type StatementQuery = z.infer<typeof statementQuerySchema>;

export const payerStatementSchema = z.object({
  payer: z.object({ id: z.uuid(), fullName: z.string(), email: z.string().nullable() }),
  from: z.iso.date(),
  to: z.iso.date(),
  timeZone: z.string(),
  currency: z.string(),
  generatedAt: dateTime,
  lines: z.array(
    z.object({
      at: dateTime,
      type: z.enum(['INVOICE', 'PAYMENT', 'REFUND', 'CREDIT', 'CREDIT_USED']),
      reference: z.string(),
      description: z.string(),
      /** Always positive: `type` gives the direction. */
      amountMinor: z.int().nonnegative(),
      status: z.string().nullable(),
    }),
  ),
  totals: z.object({
    invoicedMinor: z.int(),
    paidMinor: z.int(),
    refundedMinor: z.int(),
    creditIssuedMinor: z.int(),
    creditUsedMinor: z.int(),
    creditBalanceMinor: z.int(),
  }),
});
export type PayerStatement = z.infer<typeof payerStatementSchema>;

export const teacherStatementSchema = z.object({
  teacher: z.object({ id: z.uuid(), displayName: z.string() }),
  from: z.iso.date(),
  to: z.iso.date(),
  timeZone: z.string(),
  currency: z.string(),
  generatedAt: dateTime,
  earnings: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(EarningKind),
      at: dateTime,
      sessionId: z.uuid().nullable(),
      classAt: dateTime.nullable(),
      grossMinor: z.int(),
      commissionMinor: z.int(),
      netMinor: z.int(),
      status: z.enum(EarningStatus),
    }),
  ),
  payouts: z.array(
    z.object({
      id: z.uuid(),
      at: dateTime,
      amountMinor: z.int(),
      status: z.enum(PayoutStatus),
      reference: z.string().nullable(),
      paidAt: dateTime.nullable(),
    }),
  ),
  totals: z.object({
    grossMinor: z.int(),
    commissionMinor: z.int(),
    netMinor: z.int(),
    adjustmentsMinor: z.int(),
    paidOutMinor: z.int(),
  }),
});
export type TeacherStatement = z.infer<typeof teacherStatementSchema>;

export { minor as minorSchema };
