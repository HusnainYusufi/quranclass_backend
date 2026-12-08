import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { buildFinanceReport } from '../domain/finance-report.js';
import {
  addDays,
  type DateRange,
  firstOfMonth,
  localDate,
  monthsIn,
  rateBp,
  resolveRange,
} from '../domain/report-range.js';
import type {
  ClassesReport,
  FinanceReport,
  OverviewView,
  RangeQuery,
  TeacherReportRow,
  TeachersReport,
  TeachersReportQuery,
} from '../reporting.contracts.js';

/** Postgres returns count and sum as bigint; amounts stay far below 2^53. */
type Big = bigint | number | null;
const num = (value: Big): number => (value === null ? 0 : Number(value));
const roundOrNull = (value: number | null): number | null =>
  value === null ? null : Math.round(value);

const PENDING_APPLICATION = Prisma.sql`('SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED')`;
/** Sessions with a final attendance result (PRD §12). */
const FINALIZED = Prisma.sql`('COMPLETED', 'STUDENT_NO_SHOW', 'USTAD_NO_SHOW', 'BOTH_ABSENT', 'INTERRUPTED')`;

interface MoneyRow {
  currency: string;
  amount: Big;
}

interface OutcomeRow {
  completed: Big;
  student_no_shows: Big;
  ustad_no_shows: Big;
  both_absent: Big;
  interrupted: Big;
}

/**
 * Read-only reports over other modules' tables (PRD §25).
 *
 * This is the one documented exception to "modules touch only their own
 * tables": aggregate reports read bookings, sessions, the ledger and profiles
 * with raw SQL, inside a read-only REPEATABLE READ transaction, so every figure
 * in a report comes from one snapshot and nothing here can write. Amounts are
 * integer minor units, grouped by currency and never summed across them.
 */
@Injectable()
export class ReportsQueries {
  constructor(private readonly prisma: PrismaService) {}

  async overview(timeZone: string, now = new Date()): Promise<OverviewView> {
    const dayStart = Prisma.sql`(date_trunc('day', now() AT TIME ZONE ${timeZone}) AT TIME ZONE ${timeZone})`;
    const dayEnd = Prisma.sql`((date_trunc('day', now() AT TIME ZONE ${timeZone}) + interval '1 day') AT TIME ZONE ${timeZone})`;
    const monthStart = Prisma.sql`(date_trunc('month', now() AT TIME ZONE ${timeZone}) AT TIME ZONE ${timeZone})`;

    return this.snapshot(async (tx) => {
      const [counts] = await tx.$queryRaw<
        {
          registered_students: Big;
          active_students: Big;
          active_ustads: Big;
          pending_applications: Big;
          pending_payments: Big;
          pending_payouts: Big;
        }[]
      >(Prisma.sql`
        SELECT
          (SELECT count(*) FROM student_profiles sp JOIN users u ON u.id = sp.user_id
            WHERE u.status = 'ACTIVE') AS registered_students,
          (SELECT count(DISTINCT b.student_id) FROM bookings b
            WHERE b.status IN ('CONFIRMED', 'PAST_DUE')) AS active_students,
          (SELECT count(*) FROM teacher_profiles t WHERE t.status = 'ACTIVE') AS active_ustads,
          (SELECT count(*) FROM teacher_applications a
            WHERE a.status IN ${PENDING_APPLICATION}) AS pending_applications,
          (SELECT count(*) FROM payments p WHERE p.status = 'PENDING_VERIFICATION') AS pending_payments,
          (SELECT count(*) FROM payouts po WHERE po.status IN ('REQUESTED', 'APPROVED')) AS pending_payouts
      `);
      const pendingPaymentAmounts = await tx.$queryRaw<MoneyRow[]>(Prisma.sql`
        SELECT currency, sum(amount_minor) AS amount FROM payments
        WHERE status = 'PENDING_VERIFICATION' GROUP BY currency ORDER BY currency
      `);
      const pendingPayoutAmounts = await tx.$queryRaw<MoneyRow[]>(Prisma.sql`
        SELECT currency, sum(amount_minor) AS amount FROM payouts
        WHERE status IN ('REQUESTED', 'APPROVED') GROUP BY currency ORDER BY currency
      `);
      const bookings = await tx.$queryRaw<{ status: string; n: Big }[]>(Prisma.sql`
        SELECT status::text AS status, count(*) AS n FROM bookings GROUP BY status
      `);
      const today = await tx.$queryRaw<{ status: string; n: Big }[]>(Prisma.sql`
        SELECT status::text AS status, count(*) AS n FROM class_sessions
        WHERE starts_at >= ${dayStart} AND starts_at < ${dayEnd} AND status <> 'TENTATIVE'
        GROUP BY status
      `);
      const [attendance] = await tx.$queryRaw<OutcomeRow[]>(Prisma.sql`
        SELECT ${outcomeColumns()} FROM class_sessions
        WHERE starts_at >= now() - interval '30 days' AND starts_at < now()
          AND status IN ${FINALIZED}
      `);
      // Credits are negative in the ledger, so revenue is the negated sum.
      const revenue = await tx.$queryRaw<MoneyRow[]>(Prisma.sql`
        SELECT currency, -sum(amount_minor) AS amount FROM ledger_entries
        WHERE account = 'PLATFORM_REVENUE' AND created_at >= ${monthStart}
        GROUP BY currency ORDER BY currency
      `);

      const outcomes = toOutcomes(attendance);
      const noShows = outcomes.studentNoShows + outcomes.ustadNoShows + outcomes.bothAbsent;
      const finalized = noShows + outcomes.completed + outcomes.interrupted;
      return {
        generatedAt: now.toISOString(),
        timeZone,
        students: {
          registered: num(counts?.registered_students ?? 0),
          active: num(counts?.active_students ?? 0),
        },
        activeUstads: num(counts?.active_ustads ?? 0),
        pendingApplications: num(counts?.pending_applications ?? 0),
        pendingPayments: {
          count: num(counts?.pending_payments ?? 0),
          amounts: toMoney(pendingPaymentAmounts),
        },
        payoutsPending: {
          count: num(counts?.pending_payouts ?? 0),
          amounts: toMoney(pendingPayoutAmounts),
        },
        bookingsByStatus: toStatusCounts(bookings),
        classesTodayByStatus: toStatusCounts(today),
        last30Days: {
          finalized,
          completed: outcomes.completed,
          noShows,
          attendanceRateBp: rateBp(outcomes.completed, finalized),
          noShowRateBp: rateBp(noShows, finalized),
        },
        revenueThisMonth: toMoney(revenue),
      };
    });
  }

  /** Cash in, revenue, refunds and payouts by month, from the ledger. */
  async finance(query: RangeQuery, now = new Date()): Promise<FinanceReport> {
    const range = resolveRange(query, localDate(now, query.tz), {
      defaultFrom: (to) => firstOfMonth(to, 11),
      maxDays: 731,
    });
    const { start, end } = bounds(range, query.tz);
    const rows = await this.snapshot((tx) =>
      tx.$queryRaw<
        {
          month: string;
          currency: string;
          cash_in: Big;
          revenue: Big;
          refunds: Big;
          payouts: Big;
        }[]
      >(Prisma.sql`
        SELECT
          to_char(date_trunc('month', e.created_at AT TIME ZONE ${query.tz}), 'YYYY-MM') AS month,
          e.currency,
          sum(e.amount_minor) FILTER (WHERE e.account = 'PLATFORM_CASH' AND j.kind = 'PAYMENT_RECEIVED') AS cash_in,
          -sum(e.amount_minor) FILTER (WHERE e.account = 'PLATFORM_REVENUE') AS revenue,
          -sum(e.amount_minor) FILTER (WHERE e.account = 'PLATFORM_CASH' AND j.kind = 'REFUND_PAID') AS refunds,
          -sum(e.amount_minor) FILTER (WHERE e.account = 'PLATFORM_CASH' AND j.kind = 'PAYOUT_PAID') AS payouts
        FROM ledger_entries e
        JOIN ledger_journals j ON j.id = e.journal_id
        WHERE e.created_at >= ${start} AND e.created_at < ${end}
        GROUP BY 1, 2
        ORDER BY 1, 2
      `),
    );
    const report = buildFinanceReport(
      monthsIn(range),
      rows.map((row) => ({
        month: row.month,
        currency: row.currency,
        cashInMinor: num(row.cash_in),
        revenueMinor: num(row.revenue),
        refundsMinor: num(row.refunds),
        payoutsMinor: num(row.payouts),
      })),
    );
    return { range: { ...range, timeZone: query.tz }, ...report };
  }

  /** Session outcomes and call quality over a range of days. */
  async classes(query: RangeQuery, now = new Date()): Promise<ClassesReport> {
    const range = resolveRange(query, localDate(now, query.tz), {
      defaultFrom: (to) => addDays(to, -29),
      maxDays: 366,
    });
    const { start, end } = bounds(range, query.tz);
    return this.snapshot(async (tx) => {
      const [totals] = await tx.$queryRaw<
        (OutcomeRow & {
          under_review: Big;
          cancelled: Big;
          rescheduled: Big;
          interruption_events: Big;
        })[]
      >(Prisma.sql`
        SELECT ${outcomeColumns()},
          count(*) FILTER (WHERE status = 'UNDER_REVIEW') AS under_review,
          count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled,
          count(*) FILTER (WHERE status = 'RESCHEDULED') AS rescheduled,
          sum(interruptions) AS interruption_events
        FROM class_sessions
        WHERE starts_at >= ${start} AND starts_at < ${end} AND status <> 'TENTATIVE'
      `);
      const days = await tx.$queryRaw<(OutcomeRow & { day: string })[]>(Prisma.sql`
        SELECT to_char(starts_at AT TIME ZONE ${query.tz}, 'YYYY-MM-DD') AS day, ${outcomeColumns()}
        FROM class_sessions
        WHERE starts_at >= ${start} AND starts_at < ${end} AND status IN ${FINALIZED}
        GROUP BY 1
        ORDER BY 1
      `);
      const [quality] = await tx.$queryRaw<
        {
          samples: Big;
          sessions: Big;
          avg_rtt: number | null;
          p95_rtt: number | null;
          avg_jitter: number | null;
          avg_loss: number | null;
          poor: Big;
          audio_only: Big;
        }[]
      >(Prisma.sql`
        SELECT
          count(*) AS samples,
          count(DISTINCT session_id) AS sessions,
          avg(rtt_ms)::float8 AS avg_rtt,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY rtt_ms)::float8 AS p95_rtt,
          avg(jitter_ms)::float8 AS avg_jitter,
          avg(packet_loss_bp)::float8 AS avg_loss,
          count(*) FILTER (WHERE quality IN ('poor', 'lost')) AS poor,
          count(*) FILTER (WHERE audio_only) AS audio_only
        FROM quality_samples
        WHERE sampled_at >= ${start} AND sampled_at < ${end}
      `);
      // Join telemetry from the classroom (tap on Join to connected).
      const [joins] = await tx.$queryRaw<JoinRow[]>(Prisma.sql`
        SELECT
          count(*) AS attempts,
          count(*) FILTER (WHERE outcome = 'FAILED') AS failures,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY join_ms)
            FILTER (WHERE outcome = 'CONNECTED')::float8 AS p50_ms,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY join_ms)
            FILTER (WHERE outcome = 'CONNECTED')::float8 AS p95_ms,
          count(*) FILTER (WHERE outcome = 'CONNECTED' AND candidate_type = 'relay') AS relayed,
          count(*) FILTER (WHERE outcome = 'CONNECTED' AND protocol = 'tcp') AS tcp,
          count(*) FILTER (WHERE network_verdict IN ('weak', 'failed')) AS weak_network
        FROM class_join_attempts
        WHERE attempted_at >= ${start} AND attempted_at < ${end} AND role <> 'OBSERVER'
      `);

      const outcomes = toOutcomes(totals);
      const finalized =
        outcomes.completed +
        outcomes.studentNoShows +
        outcomes.ustadNoShows +
        outcomes.bothAbsent +
        outcomes.interrupted;
      const samples = num(quality?.samples ?? 0);
      return {
        range: { ...range, timeZone: query.tz },
        sessions: {
          ...outcomes,
          underReview: num(totals?.under_review ?? 0),
          cancelled: num(totals?.cancelled ?? 0),
          rescheduled: num(totals?.rescheduled ?? 0),
          interruptionEvents: num(totals?.interruption_events ?? 0),
          attendanceRateBp: rateBp(outcomes.completed, finalized),
        },
        byDay: days.map((day) => ({ date: day.day, ...toOutcomes(day) })),
        quality: {
          samples,
          sessionsSampled: num(quality?.sessions ?? 0),
          avgRttMs: roundOrNull(quality?.avg_rtt ?? null),
          p95RttMs: roundOrNull(quality?.p95_rtt ?? null),
          avgJitterMs: roundOrNull(quality?.avg_jitter ?? null),
          avgPacketLossBp: roundOrNull(quality?.avg_loss ?? null),
          poorShareBp: rateBp(num(quality?.poor ?? 0), samples),
          audioOnlyShareBp: rateBp(num(quality?.audio_only ?? 0), samples),
        },
        joins: joinMetrics(joins),
      };
    });
  }

  /** Per Ustad: outcomes and earnings in the range, rating and balances now. */
  async teachers(query: TeachersReportQuery, now = new Date()): Promise<TeachersReport> {
    const range = resolveRange(query, localDate(now, query.tz), {
      defaultFrom: (to) => addDays(to, -29),
      maxDays: 366,
    });
    const { start, end } = bounds(range, query.tz);
    const filters = [
      Prisma.sql`t.status <> 'APPLICANT'`,
      ...(query.status ? [Prisma.sql`t.status::text = ${query.status}`] : []),
      ...(query.q ? [Prisma.sql`position(lower(${query.q}) IN lower(t.display_name)) > 0`] : []),
      ...(query.specialization
        ? [Prisma.sql`${query.specialization}::"Specialization" = ANY(t.specializations)`]
        : []),
      ...(query.cursor ? [Prisma.sql`t.id < ${query.cursor}::uuid`] : []),
    ];
    const rows = await this.snapshot((tx) =>
      tx.$queryRaw<
        {
          id: string;
          display_name: string;
          status: string;
          rank: string | null;
          currency: string;
          rating_sum: number;
          rating_count: number;
          completed_classes: number;
          completed: Big;
          ustad_no_shows: Big;
          student_no_shows: Big;
          earned_net: Big;
          commission: Big;
          pending_balance: Big;
          available_balance: Big;
          quality_score: number | null;
        }[]
      >(Prisma.sql`
        SELECT
          t.id, t.display_name, t.status::text AS status, t.rank::text AS rank, t.currency,
          t.rating_sum, t.rating_count, t.completed_classes,
          s.completed, s.ustad_no_shows, s.student_no_shows,
          e.earned_net, e.commission, b.pending_balance, b.available_balance,
          q.score AS quality_score
        FROM teacher_profiles t
        LEFT JOIN teacher_quality_scores q ON q.teacher_id = t.id
        CROSS JOIN LATERAL (
          SELECT
            count(*) FILTER (WHERE cs.status = 'COMPLETED') AS completed,
            count(*) FILTER (WHERE cs.status IN ('USTAD_NO_SHOW', 'BOTH_ABSENT')) AS ustad_no_shows,
            count(*) FILTER (WHERE cs.status = 'STUDENT_NO_SHOW') AS student_no_shows
          FROM class_sessions cs
          WHERE cs.teacher_id = t.id AND cs.starts_at >= ${start} AND cs.starts_at < ${end}
        ) s
        CROSS JOIN LATERAL (
          SELECT sum(te.net_minor) AS earned_net, sum(te.commission_minor) AS commission
          FROM teacher_earnings te
          WHERE te.teacher_id = t.id AND te.status <> 'REVERSED'
            AND te.created_at >= ${start} AND te.created_at < ${end}
        ) e
        CROSS JOIN LATERAL (
          SELECT
            sum(te.net_minor) FILTER (WHERE te.status IN ('PENDING', 'ON_HOLD')) AS pending_balance,
            sum(te.net_minor) FILTER (WHERE te.status = 'AVAILABLE') AS available_balance
          FROM teacher_earnings te
          WHERE te.teacher_id = t.id
        ) b
        WHERE ${Prisma.join(filters, ' AND ')}
        ORDER BY t.id DESC
        LIMIT ${query.limit + 1}
      `),
    );
    const items: TeacherReportRow[] = rows.slice(0, query.limit).map((row) => ({
      teacherId: row.id,
      displayName: row.display_name,
      status: row.status,
      rank: row.rank,
      currency: row.currency,
      rating: {
        average:
          row.rating_count > 0 ? Math.round((row.rating_sum * 10) / row.rating_count) / 10 : null,
        count: row.rating_count,
      },
      lifetimeCompletedClasses: row.completed_classes,
      completed: num(row.completed),
      ustadNoShows: num(row.ustad_no_shows),
      studentNoShows: num(row.student_no_shows),
      earnedNetMinor: num(row.earned_net),
      commissionMinor: num(row.commission),
      pendingBalanceMinor: num(row.pending_balance),
      availableBalanceMinor: num(row.available_balance),
      qualityScore: row.quality_score,
    }));
    const last = items.at(-1);
    return {
      range: { ...range, timeZone: query.tz },
      items,
      nextCursor: rows.length > query.limit && last ? last.teacherId : null,
    };
  }

  /** One consistent, read-only snapshot for every query of a report. */
  private snapshot<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        return work(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}

/** Start (inclusive) and end (exclusive) instants of a calendar range in a zone. */
export function bounds(range: DateRange, timeZone: string): { start: Prisma.Sql; end: Prisma.Sql } {
  return {
    start: Prisma.sql`((${range.from})::date::timestamp AT TIME ZONE ${timeZone})`,
    end: Prisma.sql`(((${range.to})::date + 1)::timestamp AT TIME ZONE ${timeZone})`,
  };
}

function outcomeColumns(): Prisma.Sql {
  return Prisma.sql`
    count(*) FILTER (WHERE status = 'COMPLETED') AS completed,
    count(*) FILTER (WHERE status = 'STUDENT_NO_SHOW') AS student_no_shows,
    count(*) FILTER (WHERE status = 'USTAD_NO_SHOW') AS ustad_no_shows,
    count(*) FILTER (WHERE status = 'BOTH_ABSENT') AS both_absent,
    count(*) FILTER (WHERE status = 'INTERRUPTED') AS interrupted`;
}

function toOutcomes(row: OutcomeRow | undefined) {
  return {
    completed: num(row?.completed ?? 0),
    studentNoShows: num(row?.student_no_shows ?? 0),
    ustadNoShows: num(row?.ustad_no_shows ?? 0),
    bothAbsent: num(row?.both_absent ?? 0),
    interrupted: num(row?.interrupted ?? 0),
  };
}

function toMoney(rows: readonly MoneyRow[]): { currency: string; amountMinor: number }[] {
  return rows.map((row) => ({ currency: row.currency, amountMinor: num(row.amount) }));
}

function toStatusCounts(rows: readonly { status: string; n: Big }[]): Record<string, number> {
  return Object.fromEntries(rows.map((row) => [row.status, num(row.n)]));
}

export interface JoinRow {
  attempts: Big;
  failures: Big;
  p50_ms: number | null;
  p95_ms: number | null;
  relayed: Big;
  tcp: Big;
  weak_network: Big;
}

/** Join telemetry as report figures; shares of connected joins exclude failures. */
export function joinMetrics(row: JoinRow | undefined): ClassesReport['joins'] {
  const attempts = num(row?.attempts ?? 0);
  const failures = num(row?.failures ?? 0);
  const connected = attempts - failures;
  return {
    attempts,
    failures,
    failureRateBp: rateBp(failures, attempts),
    p50JoinMs: roundOrNull(row?.p50_ms ?? null),
    p95JoinMs: roundOrNull(row?.p95_ms ?? null),
    relayShareBp: rateBp(num(row?.relayed ?? 0), connected),
    tcpShareBp: rateBp(num(row?.tcp ?? 0), connected),
    weakNetworkShareBp: rateBp(num(row?.weak_network ?? 0), attempts),
  };
}
