import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import {
  BookingType,
  CommissionScope,
  CouponKind,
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
  refundedMinor: z.int(),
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
});
export type SubmitProofBody = z.infer<typeof submitProofSchema>;

export const paymentPageSchema = pageSchema(paymentSchema);

export const paymentListQuerySchema = pageQuerySchema.extend({
  status: z.enum(PaymentStatus).optional(),
});
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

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

export const adminPaymentDetailSchema = adminPaymentSchema.extend({
  /** Presigned, valid 5 minutes; every view is audited. Null while the file is being scanned. */
  proofUrl: z.url().nullable(),
});
export type AdminPaymentDetailView = z.infer<typeof adminPaymentDetailSchema>;

export const adminPaymentPageSchema = pageSchema(adminPaymentSchema);

export const verifyPaymentSchema = z.strictObject({
  receivedAmountMinor: positiveMinor,
  /** Bank statement line or wallet reference that shows the funds arrived (PRD §9). */
  statementRef: text(120),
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
});
export type EarningsSummary = z.infer<typeof earningsSummarySchema>;

export const earningSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  bookingId: z.uuid(),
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
});
export type AdminPayoutListQuery = z.infer<typeof adminPayoutListQuerySchema>;

export const markPayoutPaidSchema = z.strictObject({
  reference: text(120),
  proofFileId: z.uuid().optional(),
});
export type MarkPayoutPaidBody = z.infer<typeof markPayoutPaidSchema>;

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
  createdAt: dateTime,
});
export type RefundView = z.infer<typeof refundSchema>;
export const refundPageSchema = pageSchema(refundSchema);

export const refundListQuerySchema = pageQuerySchema.extend({
  status: z.enum(RefundStatus).optional(),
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

export { minor as minorSchema };
