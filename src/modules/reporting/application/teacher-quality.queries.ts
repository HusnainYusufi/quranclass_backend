import { Injectable } from '@nestjs/common';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { rateBp } from '../domain/report-range.js';
import type { TeacherQualityView } from '../teacher-quality.contracts.js';

type Big = bigint | number | null;
const num = (value: Big): number => (value === null ? 0 : Number(value));
const DAY_MS = 24 * 60 * 60 * 1000;
/** Joining later than this counts as a late start. */
const LATE_SECONDS = 5 * 60;
/** Assessments are expected within this time after a completed class. */
const ASSESSMENT_DUE_MS = 2 * DAY_MS;

interface OutcomeRow {
  completed: Big;
  ustad_no_shows: Big;
  student_no_shows: Big;
  both_absent: Big;
  interrupted: Big;
  under_review: Big;
}

/**
 * Quality inputs for one Ustad (PRD §6, §21). Same documented exception as
 * ReportsQueries: read-only SQL over sessions, reviews, tickets and
 * interviews, in one READ ONLY snapshot.
 */
@Injectable()
export class TeacherQualityQueries {
  constructor(private readonly prisma: PrismaService) {}

  async forTeacher(
    teacherId: string,
    windowDays: number,
    now = new Date(),
  ): Promise<TeacherQualityView> {
    const since = new Date(now.getTime() - windowDays * DAY_MS);
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const teacher = await tx.teacherProfile.findUnique({
          where: { id: teacherId },
          select: { id: true, status: true, ratingSum: true, ratingCount: true, userId: true },
        });
        if (!teacher || teacher.status === 'APPLICANT') {
          throw new NotFoundError('teacher-not-found', 'This Ustad does not exist.');
        }
        const [
          lifetime,
          recent,
          punctuality,
          reviews,
          assessments,
          connection,
          complaints,
          interview,
          stored,
        ] = await Promise.all([
          this.outcomes(tx, teacherId, null),
          this.outcomes(tx, teacherId, since),
          this.punctuality(tx, teacherId, since),
          this.reviews(tx, teacherId, since),
          this.assessments(tx, teacherId, since, now),
          this.connection(tx, teacherId, teacher.userId, since),
          this.complaints(tx, teacherId, since),
          tx.interviewAssessment.findFirst({
            where: { interview: { application: { teacherId } } },
            orderBy: { createdAt: 'desc' },
            select: { scoreHundredths: true, rank: true, createdAt: true },
          }),
          tx.teacherQualityScore.findUnique({ where: { teacherId } }),
        ]);
        return {
          teacherId,
          generatedAt: now.toISOString(),
          windowDays,
          classes: { lifetime, recent },
          punctuality,
          reviews: {
            average:
              teacher.ratingCount > 0
                ? Math.round((teacher.ratingSum / teacher.ratingCount) * 100) / 100
                : null,
            count: teacher.ratingCount,
            ...reviews,
          },
          assessments,
          connection,
          complaints,
          interview: interview
            ? {
                scoreHundredths: interview.scoreHundredths,
                rank: interview.rank,
                assessedAt: interview.createdAt.toISOString(),
              }
            : null,
          score: stored ? toStoredScore(stored) : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async outcomes(tx: Tx, teacherId: string, since: Date | null) {
    const window = since ? Prisma.sql`AND starts_at >= ${since}` : Prisma.empty;
    const [row] = await tx.$queryRaw<OutcomeRow[]>`
      SELECT
        count(*) FILTER (WHERE status = 'COMPLETED') AS completed,
        count(*) FILTER (WHERE status = 'USTAD_NO_SHOW') AS ustad_no_shows,
        count(*) FILTER (WHERE status = 'STUDENT_NO_SHOW') AS student_no_shows,
        count(*) FILTER (WHERE status = 'BOTH_ABSENT') AS both_absent,
        count(*) FILTER (WHERE status = 'INTERRUPTED') AS interrupted,
        count(*) FILTER (WHERE status = 'UNDER_REVIEW') AS under_review
      FROM class_sessions
      WHERE teacher_id = ${teacherId}::uuid ${window}`;
    const completed = num(row?.completed ?? 0);
    const outcome = {
      completed,
      ustadNoShows: num(row?.ustad_no_shows ?? 0),
      studentNoShows: num(row?.student_no_shows ?? 0),
      bothAbsent: num(row?.both_absent ?? 0),
      interrupted: num(row?.interrupted ?? 0),
      underReview: num(row?.under_review ?? 0),
    };
    const finalized =
      outcome.completed +
      outcome.ustadNoShows +
      outcome.studentNoShows +
      outcome.bothAbsent +
      outcome.interrupted;
    return { ...outcome, attendanceRateBp: rateBp(completed, finalized) };
  }

  private async punctuality(tx: Tx, teacherId: string, since: Date) {
    const [row] = await tx.$queryRaw<{ late: Big; average: Big }[]>`
      SELECT count(*) AS late, round(avg(teacher_late_seconds)) AS average
      FROM class_sessions
      WHERE teacher_id = ${teacherId}::uuid AND starts_at >= ${since}
        AND teacher_late_seconds > ${LATE_SECONDS}`;
    const late = num(row?.late ?? 0);
    return { lateJoins: late, averageLateSeconds: late > 0 ? num(row?.average ?? 0) : null };
  }

  private async reviews(tx: Tx, teacherId: string, since: Date) {
    const [row] = await tx.$queryRaw<{ recent: Big; recent_sum: Big; hidden: Big }[]>`
      SELECT
        count(*) FILTER (WHERE status = 'PUBLISHED' AND created_at >= ${since}) AS recent,
        sum(rating) FILTER (WHERE status = 'PUBLISHED' AND created_at >= ${since}) AS recent_sum,
        count(*) FILTER (WHERE status = 'HIDDEN') AS hidden
      FROM reviews
      WHERE teacher_id = ${teacherId}::uuid`;
    const recentCount = num(row?.recent ?? 0);
    return {
      recentCount,
      recentAverage:
        recentCount > 0 ? Math.round((num(row?.recent_sum ?? 0) / recentCount) * 100) / 100 : null,
      hidden: num(row?.hidden ?? 0),
    };
  }

  private async assessments(tx: Tx, teacherId: string, since: Date, now: Date) {
    const due = new Date(now.getTime() - ASSESSMENT_DUE_MS);
    const [row] = await tx.$queryRaw<{ submitted: Big; overdue: Big }[]>`
      SELECT
        count(*) FILTER (WHERE assessment_status IN ('SUBMITTED', 'REVIEWED')) AS submitted,
        count(*) FILTER (WHERE assessment_status IN ('NONE', 'DRAFT') AND ends_at < ${due}) AS overdue
      FROM class_sessions
      WHERE teacher_id = ${teacherId}::uuid AND status = 'COMPLETED' AND starts_at >= ${since}`;
    return { submitted: num(row?.submitted ?? 0), overdue: num(row?.overdue ?? 0) };
  }

  private async connection(tx: Tx, teacherId: string, userId: string, since: Date) {
    const [row] = await tx.$queryRaw<{ samples: Big; poor: Big }[]>`
      SELECT count(*) AS samples,
             count(*) FILTER (WHERE q.quality IN ('poor', 'lost')) AS poor
      FROM quality_samples q
      JOIN class_sessions s ON s.id = q.session_id
      WHERE s.teacher_id = ${teacherId}::uuid AND q.user_id = ${userId}::uuid
        AND q.sampled_at >= ${since}`;
    const samples = num(row?.samples ?? 0);
    return { samples, poorShareBp: rateBp(num(row?.poor ?? 0), samples) };
  }

  private async complaints(tx: Tx, teacherId: string, since: Date) {
    const [row] = await tx.$queryRaw<
      { complaints: Big; child_safety: Big; open: Big; verified: Big }[]
    >`
      SELECT
        count(*) FILTER (WHERE t.category = 'TEACHER_COMPLAINT') AS complaints,
        count(*) FILTER (WHERE t.category = 'CHILD_SAFETY') AS child_safety,
        count(*) FILTER (WHERE t.status NOT IN ('RESOLVED', 'CLOSED')) AS open,
        count(*) FILTER (WHERE t.complaint_outcome = 'VERIFIED') AS verified
      FROM tickets t
      LEFT JOIN class_sessions s ON s.id = t.session_id
      LEFT JOIN bookings b ON b.id = t.booking_id
      WHERE t.created_at >= ${since}
        AND t.category IN ('TEACHER_COMPLAINT', 'CHILD_SAFETY')
        AND (s.teacher_id = ${teacherId}::uuid OR b.teacher_id = ${teacherId}::uuid)`;
    return {
      teacherComplaints: num(row?.complaints ?? 0),
      childSafety: num(row?.child_safety ?? 0),
      open: num(row?.open ?? 0),
      verified: num(row?.verified ?? 0),
    };
  }
}

interface StoredComponents {
  inputs?: Record<string, number | null>;
  weights?: Record<string, number>;
  penalty?: number;
}

function toStoredScore(stored: {
  score: number | null;
  components: Prisma.JsonValue;
  windowDays: number;
  sampleSize: number;
  computedAt: Date;
}): NonNullable<TeacherQualityView['score']> {
  const components = (stored.components ?? {}) as StoredComponents;
  return {
    value: stored.score,
    inputs: components.inputs ?? {},
    weights: components.weights ?? {},
    penalty: components.penalty ?? 0,
    windowDays: stored.windowDays,
    sampleSize: stored.sampleSize,
    computedAt: stored.computedAt.toISOString(),
  };
}
