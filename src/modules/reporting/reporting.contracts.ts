import { z } from 'zod';
import { Specialization } from '../../generated/prisma/enums.js';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { timeZoneSchema } from '../../common/time/timezone.js';

/** Reports read calendar dates and months in this zone unless `tz` says otherwise. */
export const DEFAULT_REPORT_TIME_ZONE = 'Asia/Karachi';

const tz = timeZoneSchema.default(DEFAULT_REPORT_TIME_ZONE);
const isoDate = z.iso.date();
const count = z.number().int().nonnegative();
/** Basis points: 10000 = 100%. Null when there was nothing to measure. */
const basisPoints = z.number().int().nullable();
const currency = z.string().length(3);

/** One amount per currency, in integer minor units (paisa for PKR). */
export const moneySchema = z.object({ currency, amountMinor: z.number().int() });
const moneyTotals = z.array(moneySchema);
const statusCounts = z.record(z.string(), count);

export const overviewQuerySchema = z.object({ tz });
export type OverviewQuery = z.infer<typeof overviewQuerySchema>;

export const rangeQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  tz,
});
export type RangeQuery = z.infer<typeof rangeQuerySchema>;

const rangeSchema = z.object({ from: isoDate, to: isoDate, timeZone: z.string() });

export const overviewSchema = z.object({
  generatedAt: z.iso.datetime(),
  timeZone: z.string(),
  students: z.object({
    /** Learner profiles on active accounts. */
    registered: count,
    /** Learners with a confirmed or past-due booking. */
    active: count,
  }),
  activeUstads: count,
  pendingApplications: count,
  pendingPayments: z.object({ count, amounts: moneyTotals }),
  payoutsPending: z.object({ count, amounts: moneyTotals }),
  bookingsByStatus: statusCounts,
  /** Today's sessions in the report's zone, unpaid holds excluded. */
  classesTodayByStatus: statusCounts,
  last30Days: z.object({
    /** Sessions with a final attendance result. */
    finalized: count,
    completed: count,
    noShows: count,
    attendanceRateBp: basisPoints,
    noShowRateBp: basisPoints,
  }),
  /** Commission recognised this calendar month (ledger platform_revenue). */
  revenueThisMonth: moneyTotals,
});
export type OverviewView = z.infer<typeof overviewSchema>;

const financeTotalsSchema = z.object({
  currency,
  /** Verified payments received. */
  cashInMinor: z.number().int(),
  /** Commission recognised as sessions were delivered, net of reversals. */
  revenueMinor: z.number().int(),
  refundsMinor: z.number().int(),
  payoutsMinor: z.number().int(),
  /** Cash in minus refunds and payouts. */
  netCashMinor: z.number().int(),
});
export type FinanceTotals = z.infer<typeof financeTotalsSchema>;

export const financeReportSchema = z.object({
  range: rangeSchema,
  /** Every month the range touches; a month with no activity has no totals. */
  months: z.array(z.object({ month: z.string(), totals: z.array(financeTotalsSchema) })),
  totals: z.array(financeTotalsSchema),
});
export type FinanceReport = z.infer<typeof financeReportSchema>;

const classOutcomesSchema = z.object({
  completed: count,
  studentNoShows: count,
  ustadNoShows: count,
  bothAbsent: count,
  /** Sessions that ended interrupted. */
  interrupted: count,
});

export const classesReportSchema = z.object({
  range: rangeSchema,
  sessions: classOutcomesSchema.extend({
    underReview: count,
    cancelled: count,
    rescheduled: count,
    /** Disconnects counted across all sessions, including ones that recovered. */
    interruptionEvents: count,
    attendanceRateBp: basisPoints,
  }),
  byDay: z.array(classOutcomesSchema.extend({ date: isoDate })),
  quality: z.object({
    samples: count,
    sessionsSampled: count,
    avgRttMs: z.number().int().nullable(),
    p95RttMs: z.number().int().nullable(),
    avgJitterMs: z.number().int().nullable(),
    avgPacketLossBp: z.number().int().nullable(),
    /** Share of samples rated poor or lost. */
    poorShareBp: basisPoints,
    audioOnlyShareBp: basisPoints,
  }),
  /** Classroom join telemetry: tap on Join to connected, by participants (not observers). */
  joins: z.object({
    attempts: count,
    failures: count,
    failureRateBp: basisPoints,
    p50JoinMs: z.number().int().nullable(),
    p95JoinMs: z.number().int().nullable(),
    /** Connected joins whose media went through TURN. */
    relayShareBp: basisPoints,
    /** Connected joins that fell back to TCP. */
    tcpShareBp: basisPoints,
    /** Attempts whose pre-join check rated the network weak or failed. */
    weakNetworkShareBp: basisPoints,
  }),
});
export type ClassesReport = z.infer<typeof classesReportSchema>;

export const TEACHER_REPORT_STATUSES = [
  'PENDING_AGREEMENT',
  'ACTIVE',
  'SUSPENDED',
  'DEACTIVATED',
] as const;

export const teachersReportQuerySchema = rangeQuerySchema.extend({
  ...pageQuerySchema.shape,
  q: z.string().trim().min(2).max(100).optional(),
  status: z.enum(TEACHER_REPORT_STATUSES).optional(),
  specialization: z.enum(Specialization).optional(),
});
export type TeachersReportQuery = z.infer<typeof teachersReportQuerySchema>;

export const teacherReportRowSchema = z.object({
  teacherId: z.uuid(),
  displayName: z.string(),
  status: z.string(),
  rank: z.string().nullable(),
  currency,
  rating: z.object({ average: z.number().nullable(), count }),
  lifetimeCompletedClasses: count,
  /** Within the range: */
  completed: count,
  ustadNoShows: count,
  studentNoShows: count,
  earnedNetMinor: z.number().int(),
  commissionMinor: z.number().int(),
  /** Right now: */
  pendingBalanceMinor: z.number().int(),
  availableBalanceMinor: z.number().int(),
  /** Stored 90-day quality score (0–100); null before enough classes or the first run. */
  qualityScore: z.int().nullable(),
});
export type TeacherReportRow = z.infer<typeof teacherReportRowSchema>;

export const teachersReportSchema = pageSchema(teacherReportRowSchema).extend({
  range: rangeSchema,
});
export type TeachersReport = z.infer<typeof teachersReportSchema>;

export const auditLogQuerySchema = pageQuerySchema.extend({
  entityType: z.string().trim().min(1).max(60).optional(),
  entityId: z.string().trim().min(1).max(100).optional(),
  actorId: z.uuid().optional(),
  /** Exact action, or a prefix ending in "." such as "staff.". */
  action: z.string().trim().min(2).max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

export const auditLogViewSchema = z.object({
  id: z.uuid(),
  actorId: z.uuid().nullable(),
  /** Null for system actions. */
  actorName: z.string().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type AuditLogView = z.infer<typeof auditLogViewSchema>;
export const auditLogPageSchema = pageSchema(auditLogViewSchema);
