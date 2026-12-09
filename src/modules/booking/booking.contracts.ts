import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { timeZoneSchema } from '../../common/time/timezone.js';
import {
  AgreementParty,
  BookingStatus,
  BookingType,
  CancellationReason,
  CancellationStatus,
  InvoiceStatus,
  LearnerLevel,
  PeriodStatus,
  RequestStatus,
  Specialization,
} from '../../generated/prisma/enums.js';

const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const weeklySlotSchema = z.object({
  /** ISO weekday: 1 = Monday ... 7 = Sunday. */
  weekday: z.int().min(1).max(7),
  /** Minutes from local midnight, for example 1080 for 18:00. */
  startMinute: z.int().min(0).max(1439),
});

/** Parses stored weekly slots; never trust JSON columns blindly. */
export const weeklySlotsSchema = z.array(weeklySlotSchema).max(7);

const couponCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{3,40}$/, 'Coupon codes are letters, digits and dashes.');

// ── Quote ───────────────────────────────────────────────────────────────────

export const quoteQuerySchema = z.object({
  teacherId: z.uuid(),
  packageId: z.uuid(),
  /** A child the parent books for; defaults to the caller's own learner profile. */
  studentId: z.uuid().optional(),
  couponCode: couponCodeSchema.optional(),
});
export type QuoteQuery = z.infer<typeof quoteQuerySchema>;

const packageRefSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  nameUr: z.string().nullable(),
  type: z.enum(BookingType),
});

export const quoteSchema = z.object({
  package: packageRefSchema.extend({
    sessionsPerWeek: z.int(),
  }),
  durationMinutes: z.int(),
  /** Classes the price covers: one period for monthly packages. */
  sessionCount: z.int(),
  currency: z.string(),
  subtotalMinor: z.int(),
  discountMinor: z.int(),
  totalMinor: z.int(),
  coupon: z
    .object({
      code: z.string(),
      valid: z.boolean(),
      discountMinor: z.int(),
      reason: z.string().nullable(),
    })
    .nullable(),
});
export type QuoteView = z.infer<typeof quoteSchema>;

// ── Requests ────────────────────────────────────────────────────────────────

export const createBookingSchema = z.object({
  teacherId: z.uuid(),
  packageId: z.uuid(),
  studentId: z.uuid().optional(),
  specialization: z.enum(Specialization),
  /** Defaults to the learner's current level. */
  level: z.enum(LearnerLevel).optional(),
  /** Zone the times are written in; defaults to the caller's profile zone. */
  timezone: timeZoneSchema.optional(),
  /** Monthly packages: first date and the weekly pattern. */
  startDate: z.iso.date().optional(),
  weeklySlots: weeklySlotsSchema.optional(),
  /** Single-class packages: exact start times. */
  sessionStarts: z.array(instant).max(60).optional(),
  couponCode: couponCodeSchema.optional(),
  message: z.string().trim().max(1000).optional(),
});
export type CreateBookingBody = z.infer<typeof createBookingSchema>;

export const declineSchema = z.object({ reason: z.string().trim().min(3).max(1000) });
export type DeclineBody = z.infer<typeof declineSchema>;

const personRefSchema = z.object({ id: z.uuid(), name: z.string() });
const teacherRefSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  photoUrl: z.string().nullable(),
});

const priceSchema = z.object({
  currency: z.string(),
  subtotalMinor: z.int(),
  discountMinor: z.int(),
  totalMinor: z.int(),
  couponCode: z.string().nullable(),
});

export const bookingRequestSchema = z.object({
  id: z.uuid(),
  status: z.enum(RequestStatus),
  type: z.enum(BookingType),
  specialization: z.enum(Specialization),
  level: z.enum(LearnerLevel),
  durationMinutes: z.int(),
  timezone: z.string(),
  startDate: z.iso.date(),
  weeklySlots: z.array(weeklySlotSchema),
  sessionStarts: z.array(z.iso.datetime()),
  teacher: teacherRefSchema,
  student: personRefSchema,
  package: packageRefSchema,
  price: priceSchema,
  message: z.string().nullable(),
  declineReason: z.string().nullable(),
  expiresAt: z.iso.datetime(),
  respondedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  bookingId: z.uuid().nullable(),
});
export type BookingRequestView = z.infer<typeof bookingRequestSchema>;
export const bookingRequestPageSchema = pageSchema(bookingRequestSchema);

export const requestListQuerySchema = pageQuerySchema.extend({
  status: z.enum(RequestStatus).optional(),
});
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;

// ── Bookings ────────────────────────────────────────────────────────────────

export const bookingSummarySchema = z.object({
  id: z.uuid(),
  status: z.enum(BookingStatus),
  type: z.enum(BookingType),
  specialization: z.enum(Specialization),
  level: z.enum(LearnerLevel),
  durationMinutes: z.int(),
  sessionsPerWeek: z.int(),
  timezone: z.string(),
  weeklySlots: z.array(weeklySlotSchema),
  startDate: z.iso.date(),
  autoRenew: z.boolean(),
  holdExpiresAt: z.iso.datetime().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  teacher: teacherRefSchema,
  student: personRefSchema,
  package: packageRefSchema,
  createdAt: z.iso.datetime(),
});
export type BookingSummaryView = z.infer<typeof bookingSummarySchema>;
export const bookingPageSchema = pageSchema(bookingSummarySchema);

export const bookingListQuerySchema = pageQuerySchema.extend({
  /** learner: bookings the caller pays for or learns in (default); ustad: bookings the caller teaches. */
  as: z.enum(['learner', 'ustad']).default('learner'),
  status: z.enum(BookingStatus).optional(),
});
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;

export const adminBookingListQuerySchema = pageQuerySchema.extend({
  status: z.enum(BookingStatus).optional(),
  teacherId: z.uuid().optional(),
  studentId: z.uuid().optional(),
  /** Names, emails, phones and reference numbers (PRD §18 searchable tables). */
  q: z.string().trim().min(2).max(100).optional(),
});
export type AdminBookingListQuery = z.infer<typeof adminBookingListQuerySchema>;

export const adminRequestListQuerySchema = pageQuerySchema.extend({
  status: z.enum(RequestStatus).optional(),
  teacherId: z.uuid().optional(),
});
export type AdminRequestListQuery = z.infer<typeof adminRequestListQuerySchema>;

const periodSchema = z.object({
  id: z.uuid(),
  sequence: z.int(),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
  sessionCount: z.int(),
  priceMinor: z.int(),
  currency: z.string(),
  status: z.enum(PeriodStatus),
  invoice: z
    .object({
      id: z.uuid(),
      number: z.string(),
      status: z.enum(InvoiceStatus),
      totalMinor: z.int(),
      discountMinor: z.int(),
      dueAt: z.iso.datetime(),
    })
    .nullable(),
});

const cancellationSummarySchema = z.object({
  id: z.uuid(),
  status: z.enum(CancellationStatus),
  reasonCategory: z.enum(CancellationReason),
  createdAt: z.iso.datetime(),
});

export const bookingDetailSchema = bookingSummarySchema.extend({
  requestId: z.uuid(),
  /** The caller's relation to the booking. */
  myRole: z.enum(['PAYER', 'LEARNER', 'USTAD', 'STAFF']),
  periods: z.array(periodSchema),
  agreement: z
    .object({
      id: z.uuid(),
      version: z.string(),
      payerAcceptedAt: z.iso.datetime().nullable(),
      ustadAcceptedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  sessions: z.object({
    tentative: z.int(),
    upcoming: z.int(),
    completed: z.int(),
    missed: z.int(),
    cancelled: z.int(),
    nextStartsAt: z.iso.datetime().nullable(),
  }),
  pendingCancellation: cancellationSummarySchema.nullable(),
  /** What the payer should do next, if anything. */
  nextAction: z.enum(['ACCEPT_AGREEMENT', 'PAY', 'AWAIT_VERIFICATION']).nullable(),
  cancelReason: z.string().nullable(),
});
export type BookingDetailView = z.infer<typeof bookingDetailSchema>;

export const agreementSchema = z.object({
  id: z.uuid(),
  bookingId: z.uuid(),
  version: z.string(),
  terms: z.record(z.string(), z.unknown()),
  acceptances: z.array(
    z.object({ party: z.enum(AgreementParty), userId: z.uuid(), acceptedAt: z.iso.datetime() }),
  ),
  /** True when the caller is the payer and has not accepted yet. */
  needsMyAcceptance: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type AgreementView = z.infer<typeof agreementSchema>;

export const autoRenewSchema = z.object({ enabled: z.boolean() });
export type AutoRenewBody = z.infer<typeof autoRenewSchema>;

// ── Cancellations (PRD §20) ─────────────────────────────────────────────────

export const cancelRequestSchema = z.object({
  reasonCategory: z.enum(CancellationReason),
  details: z.string().trim().min(10).max(2000),
});
export type CancelRequestBody = z.infer<typeof cancelRequestSchema>;

export const cancellationSchema = z.object({
  id: z.uuid(),
  bookingId: z.uuid(),
  status: z.enum(CancellationStatus),
  reasonCategory: z.enum(CancellationReason),
  details: z.string(),
  requestedById: z.uuid(),
  refundMinor: z.int().nullable(),
  outcome: z.record(z.string(), z.unknown()).nullable(),
  decisionNote: z.string().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type CancellationView = z.infer<typeof cancellationSchema>;
export const cancellationPageSchema = pageSchema(cancellationSchema);

export const cancellationListQuerySchema = pageQuerySchema.extend({
  status: z.enum(CancellationStatus).optional(),
});
export type CancellationListQuery = z.infer<typeof cancellationListQuerySchema>;

export const cancellationPreviewSchema = z.object({
  cancellation: cancellationSchema,
  booking: bookingSummarySchema,
  /** Classes cancelled from this time; earlier ones stay due. */
  cutoff: z.iso.datetime(),
  estimatedSessions: z.int(),
  /** Value of the paid classes that will not happen, before any fee. */
  estimatedRefundMinor: z.int(),
  refundableBalanceMinor: z.int(),
  /** The fee rate the booking's agreement fixed (`cancellation.feeBasisPoints`). */
  feeBasisPoints: z.int(),
  /** Fee kept from the estimated refund; 0 when the Ustad's side or the platform is at fault. */
  estimatedFeeMinor: z.int(),
  /** The most that can go back in cash; the rest can only return as class credit. */
  cashRefundableMinor: z.int(),
  currency: z.string(),
});
export type CancellationPreview = z.infer<typeof cancellationPreviewSchema>;

export const approveCancellationSchema = z.object({
  /**
   * Overrides the cash refund. Without overrides the value of the cancelled
   * classes, less the fee, goes back in cash as far as cash was paid and the
   * rest as class credit.
   */
  refundMinor: z.int().min(0).max(100_000_000).optional(),
  /** Overrides the value returned as class credit (PRD §20 "refund or credit"). */
  creditMinor: z.int().min(0).max(100_000_000).optional(),
  /** Staff waive the cancellation fee. */
  waiveFee: z.boolean().optional(),
  note: z.string().trim().max(2000).optional(),
});
export type ApproveCancellationBody = z.infer<typeof approveCancellationSchema>;

export const rejectCancellationSchema = z.object({ note: z.string().trim().min(3).max(2000) });
export type RejectCancellationBody = z.infer<typeof rejectCancellationSchema>;

/** One learner the calling Ustad teaches or has taught (GET /me/students). */
export const teacherLearnerSchema = z.object({
  /** Learner (student profile) ID, as used by /students/:id/progress and bookings. */
  studentId: z.uuid(),
  fullName: z.string(),
  /** True for a child managed by a parent. */
  managed: z.boolean(),
  learningObjective: z.enum(Specialization).nullable(),
  currentLevel: z.enum(LearnerLevel).nullable(),
  /** ACTIVE while any booking with this Ustad is confirmed or past due. */
  status: z.enum(['ACTIVE', 'PAST']),
  activeBookings: z.int(),
  pastBookings: z.int(),
  /** When the first booking with this Ustad was made. */
  since: z.iso.datetime(),
  nextClass: z
    .object({
      sessionId: z.uuid(),
      bookingId: z.uuid(),
      startsAt: z.iso.datetime(),
      endsAt: z.iso.datetime(),
    })
    .nullable(),
  /** When this Ustad last submitted an assessment for the learner. */
  lastAssessmentAt: z.iso.datetime().nullable(),
});
export type TeacherLearnerView = z.infer<typeof teacherLearnerSchema>;

export const teacherLearnerListSchema = z.object({ items: z.array(teacherLearnerSchema) });
