import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { type QualityCounts, qualityScore } from '../domain/quality-score.js';

const DAY_MS = 24 * 60 * 60_000;
/** The window every stored score covers. */
export const QUALITY_WINDOW_DAYS = 90;
/** Joining later than this counts as a late start (same as the quality view). */
const LATE_SECONDS = 5 * 60;

type Big = bigint | number | null;
const num = (value: Big | undefined): number =>
  value === null || value === undefined ? 0 : Number(value);

interface CountsRow {
  id: string;
  finalized: Big;
  ustad_absent: Big;
  joined: Big;
  late: Big;
  completed: Big;
  assessed: Big;
  reviews: Big;
  review_avg: number | null;
  dimension_avg: number | null;
  evaluations: Big;
  evaluation_avg: number | null;
  renewals_due: Big;
  renewed: Big;
  verified: Big;
  safeguarding: Big;
}

/**
 * Ustad quality score (PRD §21, §31): attendance, punctuality, assessment
 * completion, reviews, verified complaints, moderator evaluations and
 * retention over the last 90 days, recomputed daily and stored. Staff read it
 * to improve service; it does not feed marketplace ranking.
 */
@Injectable()
export class QualityScoreService implements OnApplicationBootstrap {
  private readonly logger = new Logger(QualityScoreService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('reporting.quality-scores', DAY_MS, async () => {
      const result = await this.recompute();
      this.logger.log(`Quality scores recomputed for ${result.teachers} Ustads`);
    });
  }

  /** Recomputes every active Ustad's score, or one Ustad's. */
  async recompute(teacherId?: string, now = new Date()): Promise<{ teachers: number }> {
    const since = new Date(now.getTime() - QUALITY_WINDOW_DAYS * DAY_MS);
    const who = teacherId
      ? Prisma.sql`t.id = ${teacherId}::uuid`
      : Prisma.sql`t.status IN ('ACTIVE', 'SUSPENDED')`;
    const rows = await this.prisma.$queryRaw<CountsRow[]>(Prisma.sql`
      SELECT t.id, s.*, r.*, m.*, rn.*, c.*
      FROM teacher_profiles t
      CROSS JOIN LATERAL (
        SELECT
          count(*) FILTER (WHERE status IN ('COMPLETED', 'STUDENT_NO_SHOW', 'USTAD_NO_SHOW', 'BOTH_ABSENT', 'INTERRUPTED')) AS finalized,
          count(*) FILTER (WHERE status IN ('USTAD_NO_SHOW', 'BOTH_ABSENT')) AS ustad_absent,
          count(*) FILTER (WHERE teacher_joined_at IS NOT NULL) AS joined,
          count(*) FILTER (WHERE teacher_late_seconds > ${LATE_SECONDS}) AS late,
          count(*) FILTER (WHERE status = 'COMPLETED') AS completed,
          count(*) FILTER (WHERE status = 'COMPLETED' AND assessment_status IN ('SUBMITTED', 'REVIEWED')) AS assessed
        FROM class_sessions
        WHERE teacher_id = t.id AND starts_at >= ${since} AND starts_at < ${now}
      ) s
      CROSS JOIN LATERAL (
        SELECT count(*) AS reviews, avg(rating)::float8 AS review_avg,
          avg((teaching_quality + quran_knowledge + communication + punctuality + professionalism) / 5.0)::float8 AS dimension_avg
        FROM reviews
        WHERE teacher_id = t.id AND status = 'PUBLISHED' AND created_at >= ${since}
      ) r
      CROSS JOIN LATERAL (
        SELECT count(ml.evaluation_score) AS evaluations, avg(ml.evaluation_score)::float8 AS evaluation_avg
        FROM monitoring_logs ml JOIN class_sessions cs ON cs.id = ml.session_id
        WHERE cs.teacher_id = t.id AND ml.created_at >= ${since}
      ) m
      CROSS JOIN LATERAL (
        SELECT count(*) AS renewals_due,
          count(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM booking_periods n
            WHERE n.booking_id = p.booking_id AND n.sequence = p.sequence + 1 AND n.status = 'PAID'
          )) AS renewed
        FROM booking_periods p JOIN bookings b ON b.id = p.booking_id
        WHERE b.teacher_id = t.id AND b.type = 'MONTHLY' AND p.status = 'PAID'
          AND p.ends_on >= ${since}::date AND p.ends_on < ${now}::date
      ) rn
      CROSS JOIN LATERAL (
        SELECT
          count(*) FILTER (WHERE tk.category = 'TEACHER_COMPLAINT') AS verified,
          count(*) FILTER (WHERE tk.category = 'CHILD_SAFETY') AS safeguarding
        FROM tickets tk
        LEFT JOIN class_sessions ts ON ts.id = tk.session_id
        LEFT JOIN bookings tb ON tb.id = tk.booking_id
        WHERE tk.complaint_outcome = 'VERIFIED' AND tk.complaint_outcome_at >= ${since}
          AND (ts.teacher_id = t.id OR tb.teacher_id = t.id)
      ) c
      WHERE ${who}`);
    for (const row of rows) {
      const counts = toCounts(row);
      const result = qualityScore(counts);
      const data = {
        score: result.score,
        components: {
          inputs: result.inputs,
          weights: result.weights,
          penalty: result.penalty,
          counts: { ...counts },
        } as unknown as Prisma.InputJsonObject,
        windowDays: QUALITY_WINDOW_DAYS,
        sampleSize: counts.finalized,
        computedAt: now,
      };
      await this.prisma.teacherQualityScore.upsert({
        where: { teacherId: row.id },
        create: { teacherId: row.id, ...data },
        update: data,
      });
    }
    return { teachers: rows.length };
  }
}

function toCounts(row: CountsRow): QualityCounts {
  return {
    finalized: num(row.finalized),
    ustadAbsent: num(row.ustad_absent),
    joined: num(row.joined),
    lateJoins: num(row.late),
    completed: num(row.completed),
    assessed: num(row.assessed),
    reviews: num(row.reviews),
    reviewAverage: row.review_avg,
    dimensionAverage: row.dimension_avg,
    evaluations: num(row.evaluations),
    evaluationAverage: row.evaluation_avg,
    renewalsDue: num(row.renewals_due),
    renewed: num(row.renewed),
    verifiedComplaints: num(row.verified),
    verifiedSafeguarding: num(row.safeguarding),
  };
}
