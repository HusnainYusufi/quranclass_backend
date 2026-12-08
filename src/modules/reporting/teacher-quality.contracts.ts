import { z } from 'zod';
import { TeacherRank } from '../../generated/prisma/enums.js';

/**
 * Quality inputs for one Ustad (PRD §6 "rank reflects ongoing quality
 * evaluation", §21). Read by staff deciding a rank or a suspension.
 */

const count = z.int().min(0);
const bp = z.int().min(0).max(10_000).nullable();

const outcomesSchema = z.object({
  completed: count,
  ustadNoShows: count,
  studentNoShows: count,
  bothAbsent: count,
  interrupted: count,
  underReview: count,
  /** Completed ÷ finalized, basis points; null with nothing finalized. */
  attendanceRateBp: bp,
});

export const teacherQualitySchema = z.object({
  teacherId: z.uuid(),
  generatedAt: z.iso.datetime(),
  /** Length of the "recent" window, in days. */
  windowDays: z.int(),
  classes: z.object({ lifetime: outcomesSchema, recent: outcomesSchema }),
  punctuality: z.object({
    /** Recent classes the Ustad joined more than five minutes late. */
    lateJoins: count,
    /** Average lateness when late, in seconds; null when never late. */
    averageLateSeconds: z.int().nullable(),
  }),
  reviews: z.object({
    average: z.number().nullable(),
    count,
    recentAverage: z.number().nullable(),
    recentCount: count,
    hidden: count,
  }),
  assessments: z.object({
    /** Recent completed classes with a submitted or reviewed assessment. */
    submitted: count,
    /** Completed more than two days ago and still without a submitted assessment. */
    overdue: count,
  }),
  connection: z.object({ samples: count, poorShareBp: bp }),
  complaints: z.object({
    /** Recent teacher complaints and child-safety reports about this Ustad's classes. */
    teacherComplaints: count,
    childSafety: count,
    open: count,
    /** Of those, decided by staff as verified (counts against the quality score). */
    verified: count,
  }),
  interview: z
    .object({ scoreHundredths: z.int(), rank: z.enum(TeacherRank), assessedAt: z.iso.datetime() })
    .nullable(),
  /**
   * The stored quality score (0–100), recomputed daily over 90 days; null
   * before the first run. For improving service, not marketplace ranking.
   */
  score: z
    .object({
      value: z.int().min(0).max(100).nullable(),
      inputs: z.record(z.string(), z.int().nullable()),
      weights: z.record(z.string(), z.int()),
      penalty: z.int(),
      windowDays: z.int(),
      sampleSize: count,
      computedAt: z.iso.datetime(),
    })
    .nullable(),
});

export type TeacherQualityView = z.infer<typeof teacherQualitySchema>;

export const teacherQualityQuerySchema = z.object({
  windowDays: z.coerce.number().int().min(7).max(365).default(90),
});

export type TeacherQualityQuery = z.infer<typeof teacherQualityQuerySchema>;
