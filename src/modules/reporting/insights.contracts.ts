import { z } from 'zod';
import { Specialization, TicketCategory, TicketPriority } from '../../generated/prisma/enums.js';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { moneySchema, overviewSchema, rangeQuerySchema } from './reporting.contracts.js';

/**
 * The remaining RPT-01 reports (PRD §31): acquisition, booking funnel,
 * retention, utilization, support, reviews and learner performance, with the
 * shared filters. Dates are calendar days in `tz`; rates are basis points
 * (10000 = 100%), null when there was nothing to measure.
 */

const isoDate = z.iso.date();
const count = z.number().int().nonnegative();
const bp = z.number().int().nullable();
const rangeSchema = z.object({ from: isoDate, to: isoDate, timeZone: z.string() });

/** Filters shared by the reports; each report applies those that make sense for it. */
export const reportFiltersSchema = rangeQuerySchema.extend({
  teacherId: z.uuid().optional(),
  studentId: z.uuid().optional(),
  /** The course: what the booking teaches. */
  specialization: z.enum(Specialization).optional(),
  /** ISO 3166-1 alpha-2 country of the learner (or applicant). */
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .transform((value) => value.toUpperCase())
    .optional(),
  packageId: z.uuid().optional(),
});
export type ReportFilters = z.infer<typeof reportFiltersSchema>;

export const acquisitionReportSchema = z.object({
  range: rangeSchema,
  students: z.object({
    /** Accounts created in the range with a learner profile or parent role. */
    registered: count,
    phoneVerified: count,
    onboarded: count,
    /** Of those registered, how many had a confirmed booking by now. */
    converted: count,
    conversionRateBp: bp,
  }),
  byWeek: z.array(
    z.object({ week: isoDate, registered: count, onboarded: count, converted: count }),
  ),
  teachers: z.object({
    submitted: count,
    approved: count,
    rejected: count,
    /** Submitted in the range and still being reviewed. */
    inReview: count,
    approvalRateBp: bp,
    /** Median days from submission to decision, for decisions in the range. */
    medianDaysToDecision: z.number().nullable(),
  }),
});
export type AcquisitionReport = z.infer<typeof acquisitionReportSchema>;

const breakdownRow = z.object({
  key: z.string(),
  label: z.string(),
  requests: count,
  accepted: count,
  confirmed: count,
});

export const bookingsReportSchema = z.object({
  range: rangeSchema,
  requests: z.object({
    created: count,
    accepted: count,
    declined: count,
    expired: count,
    withdrawn: count,
    pending: count,
    acceptanceRateBp: bp,
  }),
  bookings: z.object({
    created: count,
    confirmed: count,
    cancelled: count,
    expired: count,
    /** Request to confirmed booking. */
    conversionRateBp: bp,
    cancellationRateBp: bp,
  }),
  bySpecialization: z.array(breakdownRow),
  byPackage: z.array(breakdownRow),
});
export type BookingsReport = z.infer<typeof bookingsReportSchema>;

export const retentionReportSchema = z.object({
  range: rangeSchema,
  months: z.array(
    z.object({
      month: z.string(),
      /** Learners with at least one completed class in the month. */
      activeStudents: count,
      renewalsDue: count,
      renewed: count,
      churned: count,
      retentionBp: bp,
    }),
  ),
  totals: z.object({ renewalsDue: count, renewed: count, churned: count, retentionBp: bp }),
});
export type RetentionReport = z.infer<typeof retentionReportSchema>;

export const utilizationReportSchema = z.object({
  range: rangeSchema,
  totals: z.object({ availableMinutes: count, bookedMinutes: count, utilizationBp: bp }),
  items: z.array(
    z.object({
      teacherId: z.uuid(),
      displayName: z.string(),
      availableMinutes: count,
      bookedMinutes: count,
      completedMinutes: count,
      utilizationBp: bp,
    }),
  ),
});
export type UtilizationReport = z.infer<typeof utilizationReportSchema>;

export const supportReportSchema = z.object({
  range: rangeSchema,
  opened: count,
  resolved: count,
  /** Open now, whenever they were opened. */
  openNow: count,
  byCategory: z.array(z.object({ category: z.enum(TicketCategory), opened: count, open: count })),
  byPriority: z.array(
    z.object({
      priority: z.enum(TicketPriority),
      opened: count,
      responded: count,
      withinTarget: count,
      targetMinutes: count,
    }),
  ),
  firstResponse: z.object({
    responded: count,
    medianMinutes: z.number().int().nullable(),
    p90Minutes: z.number().int().nullable(),
    withinTargetBp: bp,
  }),
  resolution: z.object({
    resolved: count,
    medianHours: z.number().nullable(),
    p90Hours: z.number().nullable(),
  }),
  complaints: z.object({ verified: count, notVerified: count, undecided: count }),
});
export type SupportReport = z.infer<typeof supportReportSchema>;

const dimensionsSchema = z.object({
  teachingQuality: z.number().nullable(),
  quranKnowledge: z.number().nullable(),
  communication: z.number().nullable(),
  punctuality: z.number().nullable(),
  professionalism: z.number().nullable(),
});

export const reviewsReportSchema = z.object({
  range: rangeSchema,
  published: count,
  hidden: count,
  average: z.number().nullable(),
  distribution: z.array(z.object({ stars: z.number().int(), count })),
  dimensions: dimensionsSchema,
  byMonth: z.array(z.object({ month: z.string(), count, average: z.number().nullable() })),
});
export type ReviewsReport = z.infer<typeof reviewsReportSchema>;

export const studentsReportQuerySchema = reportFiltersSchema.extend({
  ...pageQuerySchema.shape,
  q: z.string().trim().min(2).max(100).optional(),
});
export type StudentsReportQuery = z.infer<typeof studentsReportQuerySchema>;

export const studentReportRowSchema = z.object({
  studentId: z.uuid(),
  fullName: z.string(),
  country: z.string().nullable(),
  learningObjective: z.enum(Specialization),
  currentLevel: z.string(),
  completed: count,
  studentNoShows: count,
  finalized: count,
  attendanceRateBp: bp,
  assessmentsSubmitted: count,
  passed: count,
  needsRevision: count,
  lastAssessmentAt: z.iso.datetime().nullable(),
  certificates: count,
});
export type StudentReportRow = z.infer<typeof studentReportRowSchema>;

export const studentsReportSchema = z.object({
  range: rangeSchema,
  items: z.array(studentReportRowSchema),
  nextCursor: z.uuid().nullable(),
});
export type StudentsReport = z.infer<typeof studentsReportSchema>;

/** Business KPIs of PRD §31 over the last 30 days. */
export const kpisSchema = z.object({
  days: z.number().int(),
  bookingConversionBp: bp,
  firstClassAttendanceBp: bp,
  monthlyRetentionBp: bp,
  teacherUtilizationBp: bp,
  /** Mean hours from proof submitted to verification. */
  averageVerifyHours: z.number().nullable(),
  /** Cash in per learner with a paid invoice, per currency. */
  averageRevenuePerStudent: z.array(moneySchema),
  /** Ended bookings that ran to completion rather than being cancelled. */
  completionBp: bp,
  teacherNoShowBp: bp,
  /** Mean overall rating of reviews written in the window. */
  satisfaction: z.number().nullable(),
});
export type KpisView = z.infer<typeof kpisSchema>;

/** The admin overview with the business KPIs of PRD §31. */
export const overviewWithKpisSchema = overviewSchema.extend({ kpis: kpisSchema });
export type OverviewWithKpis = z.infer<typeof overviewWithKpisSchema>;

/** Date range for an admin list export (rows created in the range). */
export const exportQuerySchema = rangeQuerySchema;
export type ExportQuery = z.infer<typeof exportQuerySchema>;
