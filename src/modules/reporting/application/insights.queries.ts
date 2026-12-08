import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import {
  availableMinutes,
  FIRST_RESPONSE_TARGET_MINUTES,
  retentionMonth,
  type TicketPriorityKey,
  utilizationBp,
  withinTarget,
} from '../domain/insights.js';
import {
  addDays,
  firstOfMonth,
  localDate,
  monthsIn,
  rateBp,
  resolveRange,
} from '../domain/report-range.js';
import type {
  AcquisitionReport,
  BookingsReport,
  KpisView,
  ReportFilters,
  RetentionReport,
  ReviewsReport,
  StudentsReport,
  StudentsReportQuery,
  SupportReport,
  UtilizationReport,
} from '../insights.contracts.js';
import { bounds } from './reports.queries.js';

type Big = bigint | number | null;
const num = (value: Big | undefined): number =>
  value === null || value === undefined ? 0 : Number(value);
const round1 = (value: number | null): number | null =>
  value === null ? null : Math.round(value * 10) / 10;

const TICKET_PRIORITIES: readonly TicketPriorityKey[] = ['URGENT', 'HIGH', 'NORMAL', 'LOW'];
const PENDING_APPLICATION = Prisma.sql`('SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED')`;
const FINALIZED = Prisma.sql`('COMPLETED', 'STUDENT_NO_SHOW', 'USTAD_NO_SHOW', 'BOTH_ABSENT', 'INTERRUPTED')`;
const BOOKED = Prisma.sql`status NOT IN ('TENTATIVE', 'CANCELLED', 'RESCHEDULED')`;

/**
 * The remaining RPT-01 reports (PRD §31). Same documented exception as
 * ReportsQueries: read-only SQL across modules, one REPEATABLE READ, READ
 * ONLY snapshot per report.
 */
@Injectable()
export class InsightsQueries {
  constructor(private readonly prisma: PrismaService) {}

  /** Registrations, verification and conversion; Ustad applications and decisions. */
  async acquisition(query: ReportFilters, now = new Date()): Promise<AcquisitionReport> {
    const range = this.range(query, now, 89, 366);
    const { start, end } = bounds(range, query.tz);
    const country = query.country ? Prisma.sql`AND u.country = ${query.country}` : Prisma.empty;
    const appCountry = query.country ? Prisma.sql`AND a.country = ${query.country}` : Prisma.empty;
    return this.snapshot(async (tx) => {
      const learners = Prisma.sql`
        SELECT u.id, u.created_at, u.phone_verified_at, u.onboarded_at,
          EXISTS (
            SELECT 1 FROM bookings b
            LEFT JOIN student_profiles sp ON sp.id = b.student_id
            WHERE b.confirmed_at IS NOT NULL AND (b.payer_id = u.id OR sp.user_id = u.id)
          ) AS converted
        FROM users u
        WHERE u.created_at >= ${start} AND u.created_at < ${end} ${country}
          AND (EXISTS (SELECT 1 FROM student_profiles sp WHERE sp.user_id = u.id)
            OR EXISTS (SELECT 1 FROM guardian_profiles gp WHERE gp.user_id = u.id))`;
      const [students] = await tx.$queryRaw<
        { registered: Big; phone: Big; onboarded: Big; converted: Big }[]
      >(Prisma.sql`
        SELECT count(*) AS registered,
          count(*) FILTER (WHERE phone_verified_at IS NOT NULL) AS phone,
          count(*) FILTER (WHERE onboarded_at IS NOT NULL) AS onboarded,
          count(*) FILTER (WHERE converted) AS converted
        FROM (${learners}) l`);
      const weeks = await tx.$queryRaw<
        { week: string; registered: Big; onboarded: Big; converted: Big }[]
      >(Prisma.sql`
        SELECT to_char(date_trunc('week', created_at AT TIME ZONE ${query.tz}), 'YYYY-MM-DD') AS week,
          count(*) AS registered,
          count(*) FILTER (WHERE onboarded_at IS NOT NULL) AS onboarded,
          count(*) FILTER (WHERE converted) AS converted
        FROM (${learners}) l GROUP BY 1 ORDER BY 1`);
      const [apps] = await tx.$queryRaw<
        {
          submitted: Big;
          approved: Big;
          rejected: Big;
          in_review: Big;
          median_days: number | null;
        }[]
      >(Prisma.sql`
        SELECT
          count(*) FILTER (WHERE a.submitted_at >= ${start} AND a.submitted_at < ${end}) AS submitted,
          count(*) FILTER (WHERE a.status = 'APPROVED' AND a.decided_at >= ${start} AND a.decided_at < ${end}) AS approved,
          count(*) FILTER (WHERE a.status = 'REJECTED' AND a.decided_at >= ${start} AND a.decided_at < ${end}) AS rejected,
          count(*) FILTER (WHERE a.status IN ${PENDING_APPLICATION}
            AND a.submitted_at >= ${start} AND a.submitted_at < ${end}) AS in_review,
          (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM a.decided_at - a.submitted_at) / 86400)
            FILTER (WHERE a.status IN ('APPROVED', 'REJECTED') AND a.decided_at >= ${start}
              AND a.decided_at < ${end} AND a.submitted_at IS NOT NULL))::float8 AS median_days
        FROM teacher_applications a
        WHERE (a.submitted_at IS NOT NULL OR a.decided_at IS NOT NULL) ${appCountry}`);
      const registered = num(students?.registered);
      const converted = num(students?.converted);
      const approved = num(apps?.approved);
      const rejected = num(apps?.rejected);
      return {
        range: { ...range, timeZone: query.tz },
        students: {
          registered,
          phoneVerified: num(students?.phone),
          onboarded: num(students?.onboarded),
          converted,
          conversionRateBp: rateBp(converted, registered),
        },
        byWeek: weeks.map((w) => ({
          week: w.week,
          registered: num(w.registered),
          onboarded: num(w.onboarded),
          converted: num(w.converted),
        })),
        teachers: {
          submitted: num(apps?.submitted),
          approved,
          rejected,
          inReview: num(apps?.in_review),
          approvalRateBp: rateBp(approved, approved + rejected),
          medianDaysToDecision: round1(apps?.median_days ?? null),
        },
      };
    });
  }

  /** Requests to confirmed bookings, with breakdowns by course and package. */
  async bookings(query: ReportFilters, now = new Date()): Promise<BookingsReport> {
    const range = this.range(query, now, 29, 366);
    const { start, end } = bounds(range, query.tz);
    const where = Prisma.join(
      [
        Prisma.sql`r.created_at >= ${start} AND r.created_at < ${end}`,
        ...this.bookingFilters(query, 'r'),
      ],
      ' AND ',
    );
    const bookingWhere = Prisma.join(
      [
        Prisma.sql`b.created_at >= ${start} AND b.created_at < ${end}`,
        ...this.bookingFilters(query, 'b'),
      ],
      ' AND ',
    );
    return this.snapshot(async (tx) => {
      const [requests] = await tx.$queryRaw<Record<string, Big>[]>(Prisma.sql`
        SELECT count(*) AS created,
          count(*) FILTER (WHERE r.status = 'ACCEPTED') AS accepted,
          count(*) FILTER (WHERE r.status = 'DECLINED') AS declined,
          count(*) FILTER (WHERE r.status = 'EXPIRED') AS expired,
          count(*) FILTER (WHERE r.status = 'WITHDRAWN') AS withdrawn,
          count(*) FILTER (WHERE r.status = 'PENDING') AS pending,
          count(*) FILTER (WHERE bk.confirmed_at IS NOT NULL) AS converted
        FROM booking_requests r
        LEFT JOIN bookings bk ON bk.request_id = r.id
        LEFT JOIN student_profiles sp ON sp.id = r.student_id
        LEFT JOIN users su ON su.id = sp.user_id
        WHERE ${where}`);
      const [bookings] = await tx.$queryRaw<Record<string, Big>[]>(Prisma.sql`
        SELECT count(*) AS created,
          count(*) FILTER (WHERE b.confirmed_at IS NOT NULL) AS confirmed,
          count(*) FILTER (WHERE b.status = 'CANCELLED') AS cancelled,
          count(*) FILTER (WHERE b.status = 'EXPIRED') AS expired
        FROM bookings b
        LEFT JOIN student_profiles sp ON sp.id = b.student_id
        LEFT JOIN users su ON su.id = sp.user_id
        WHERE ${bookingWhere}`);
      const breakdown = (group: Prisma.Sql) =>
        tx.$queryRaw<
          { key: string; label: string; requests: Big; accepted: Big; confirmed: Big }[]
        >(
          Prisma.sql`
            SELECT ${group}, count(*) AS requests,
              count(*) FILTER (WHERE r.status = 'ACCEPTED') AS accepted,
              count(*) FILTER (WHERE bk.confirmed_at IS NOT NULL) AS confirmed
            FROM booking_requests r
            LEFT JOIN bookings bk ON bk.request_id = r.id
            LEFT JOIN packages p ON p.id = r.package_id
            LEFT JOIN student_profiles sp ON sp.id = r.student_id
            LEFT JOIN users su ON su.id = sp.user_id
            WHERE ${where}
            GROUP BY 1, 2 ORDER BY requests DESC`,
        );
      const [bySpecialization, byPackage] = await Promise.all([
        breakdown(Prisma.sql`r.specialization::text AS key, r.specialization::text AS label`),
        breakdown(Prisma.sql`r.package_id::text AS key, p.name AS label`),
      ]);
      const created = num(requests?.created);
      const bookingsCreated = num(bookings?.created);
      const toRow = (row: {
        key: string;
        label: string;
        requests: Big;
        accepted: Big;
        confirmed: Big;
      }) => ({
        key: row.key,
        label: row.label,
        requests: num(row.requests),
        accepted: num(row.accepted),
        confirmed: num(row.confirmed),
      });
      return {
        range: { ...range, timeZone: query.tz },
        requests: {
          created,
          accepted: num(requests?.accepted),
          declined: num(requests?.declined),
          expired: num(requests?.expired),
          withdrawn: num(requests?.withdrawn),
          pending: num(requests?.pending),
          acceptanceRateBp: rateBp(num(requests?.accepted), created - num(requests?.pending)),
        },
        bookings: {
          created: bookingsCreated,
          confirmed: num(bookings?.confirmed),
          cancelled: num(bookings?.cancelled),
          expired: num(bookings?.expired),
          conversionRateBp: rateBp(num(requests?.converted), created),
          cancellationRateBp: rateBp(num(bookings?.cancelled), bookingsCreated),
        },
        bySpecialization: bySpecialization.map(toRow),
        byPackage: byPackage.map(toRow),
      };
    });
  }

  /** Monthly renewals, churn and active learners. */
  async retention(query: ReportFilters, now = new Date()): Promise<RetentionReport> {
    const range = this.range(query, now, -1, 731, (to) => firstOfMonth(to, 11));
    const { start, end } = bounds(range, query.tz);
    const today = localDate(now, query.tz);
    const filters = this.bookingFilters(query, 'b');
    const extra =
      filters.length > 0 ? Prisma.sql`AND ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    return this.snapshot(async (tx) => {
      const due = await tx.$queryRaw<{ month: string; due: Big; renewed: Big }[]>(Prisma.sql`
        SELECT to_char(p.ends_on, 'YYYY-MM') AS month, count(*) AS due,
          count(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM booking_periods n
            WHERE n.booking_id = p.booking_id AND n.sequence = p.sequence + 1 AND n.status = 'PAID'
          )) AS renewed
        FROM booking_periods p
        JOIN bookings b ON b.id = p.booking_id
        LEFT JOIN student_profiles sp ON sp.id = b.student_id
        LEFT JOIN users su ON su.id = sp.user_id
        WHERE b.type = 'MONTHLY' AND p.status = 'PAID'
          AND p.ends_on >= ${range.from}::date AND p.ends_on <= ${range.to}::date
          AND p.ends_on < ${today}::date ${extra}
        GROUP BY 1`);
      const active = await tx.$queryRaw<{ month: string; n: Big }[]>(Prisma.sql`
        SELECT to_char(cs.starts_at AT TIME ZONE ${query.tz}, 'YYYY-MM') AS month,
          count(DISTINCT cs.student_id) AS n
        FROM class_sessions cs
        JOIN bookings b ON b.id = cs.booking_id
        LEFT JOIN student_profiles sp ON sp.id = b.student_id
        LEFT JOIN users su ON su.id = sp.user_id
        WHERE cs.status = 'COMPLETED' AND cs.starts_at >= ${start} AND cs.starts_at < ${end} ${extra}
        GROUP BY 1`);
      const dueBy = new Map(due.map((row) => [row.month, row]));
      const activeBy = new Map(active.map((row) => [row.month, num(row.n)]));
      const months = monthsIn(range).map((month) => ({
        month,
        activeStudents: activeBy.get(month) ?? 0,
        ...retentionMonth(num(dueBy.get(month)?.due ?? 0), num(dueBy.get(month)?.renewed ?? 0)),
      }));
      const totalDue = months.reduce((sum, m) => sum + m.renewalsDue, 0);
      const totalRenewed = months.reduce((sum, m) => sum + m.renewed, 0);
      const totals = retentionMonth(totalDue, totalRenewed);
      return {
        range: { ...range, timeZone: query.tz },
        months,
        totals: {
          renewalsDue: totals.renewalsDue,
          renewed: totals.renewed,
          churned: totals.churned,
          retentionBp: totals.retentionBp,
        },
      };
    });
  }

  /** Booked against offered teaching time per active Ustad. */
  async utilization(query: ReportFilters, now = new Date()): Promise<UtilizationReport> {
    const range = this.range(query, now, 29, 366);
    const { start, end } = bounds(range, query.tz);
    const teacherFilters = [
      Prisma.sql`t.status = 'ACTIVE'`,
      ...(query.teacherId ? [Prisma.sql`t.id = ${query.teacherId}::uuid`] : []),
      ...(query.specialization
        ? [Prisma.sql`${query.specialization}::"Specialization" = ANY(t.specializations)`]
        : []),
    ];
    return this.snapshot(async (tx) => {
      const teachers = await tx.$queryRaw<
        { id: string; display_name: string; booked: Big; completed: Big }[]
      >(Prisma.sql`
        SELECT t.id, t.display_name,
          (SELECT sum(cs.duration_minutes) FROM class_sessions cs
            WHERE cs.teacher_id = t.id AND cs.starts_at >= ${start} AND cs.starts_at < ${end}
              AND cs.${BOOKED}) AS booked,
          (SELECT sum(cs.duration_minutes) FROM class_sessions cs
            WHERE cs.teacher_id = t.id AND cs.starts_at >= ${start} AND cs.starts_at < ${end}
              AND cs.status = 'COMPLETED') AS completed
        FROM teacher_profiles t
        WHERE ${Prisma.join(teacherFilters, ' AND ')}
        ORDER BY t.display_name`);
      const rules = await tx.availabilityRule.findMany({
        where: { teacherId: { in: teachers.map((t) => t.id) } },
        select: { teacherId: true, weekday: true, startMinute: true, endMinute: true },
      });
      const byTeacher = new Map<string, typeof rules>();
      for (const rule of rules) {
        byTeacher.set(rule.teacherId, [...(byTeacher.get(rule.teacherId) ?? []), rule]);
      }
      const items = teachers.map((t) => {
        const available = availableMinutes(byTeacher.get(t.id) ?? [], range);
        const booked = num(t.booked);
        return {
          teacherId: t.id,
          displayName: t.display_name,
          availableMinutes: available,
          bookedMinutes: booked,
          completedMinutes: num(t.completed),
          utilizationBp: utilizationBp(booked, available),
        };
      });
      const available = items.reduce((sum, i) => sum + i.availableMinutes, 0);
      const booked = items.reduce((sum, i) => sum + i.bookedMinutes, 0);
      return {
        range: { ...range, timeZone: query.tz },
        totals: {
          availableMinutes: available,
          bookedMinutes: booked,
          utilizationBp: utilizationBp(booked, available),
        },
        items: items.sort((a, b) => (b.utilizationBp ?? -1) - (a.utilizationBp ?? -1)),
      };
    });
  }

  /** Ticket volume, response and resolution times, and complaint findings. */
  async support(query: ReportFilters, now = new Date()): Promise<SupportReport> {
    const range = this.range(query, now, 29, 366);
    const { start, end } = bounds(range, query.tz);
    return this.snapshot(async (tx) => {
      const rows = await tx.$queryRaw<
        {
          category: string;
          priority: TicketPriorityKey;
          status: string;
          created_in: boolean;
          first_minutes: number | null;
          complaint_outcome: string | null;
        }[]
      >(Prisma.sql`
        SELECT t.category::text AS category, t.priority::text AS priority, t.status::text AS status,
          (t.created_at >= ${start} AND t.created_at < ${end}) AS created_in,
          (SELECT extract(epoch FROM min(m.created_at) - t.created_at) / 60 FROM ticket_messages m
            WHERE m.ticket_id = t.id AND NOT m.internal AND m.author_id <> t.requester_id)::float8 AS first_minutes,
          t.complaint_outcome::text AS complaint_outcome
        FROM tickets t
        WHERE (t.created_at >= ${start} AND t.created_at < ${end})
          OR t.status NOT IN ('RESOLVED', 'CLOSED')`);
      const [resolution] = await tx.$queryRaw<
        { resolved: Big; median: number | null; p90: number | null }[]
      >(
        Prisma.sql`
          SELECT count(*) AS resolved,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM resolved_at - created_at) / 3600)::float8 AS median,
            percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM resolved_at - created_at) / 3600)::float8 AS p90
          FROM tickets WHERE resolved_at >= ${start} AND resolved_at < ${end}`,
      );
      const inRange = rows.filter((row) => row.created_in);
      const categories = new Map<string, { opened: number; open: number }>();
      for (const row of rows) {
        const entry = categories.get(row.category) ?? { opened: 0, open: 0 };
        if (row.created_in) entry.opened += 1;
        if (row.status !== 'RESOLVED' && row.status !== 'CLOSED') entry.open += 1;
        categories.set(row.category, entry);
      }
      const responses = inRange
        .filter((row) => row.first_minutes !== null)
        .map((row) => ({ priority: row.priority, minutes: row.first_minutes as number }));
      const sorted = responses.map((r) => r.minutes).sort((a, b) => a - b);
      const quantile = (q: number) =>
        sorted.length === 0
          ? null
          : Math.round(
              sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] as number,
            );
      const within = responses.filter((r) => withinTarget(r.priority, r.minutes)).length;
      const complaints = inRange.filter((row) =>
        ['TEACHER_COMPLAINT', 'CHILD_SAFETY'].includes(row.category),
      );
      return {
        range: { ...range, timeZone: query.tz },
        opened: inRange.length,
        resolved: num(resolution?.resolved),
        openNow: rows.filter((row) => row.status !== 'RESOLVED' && row.status !== 'CLOSED').length,
        byCategory: [...categories.entries()]
          .map(([category, value]) => ({
            category: category as SupportReport['byCategory'][number]['category'],
            ...value,
          }))
          .sort((a, b) => b.opened - a.opened),
        byPriority: TICKET_PRIORITIES.map((priority) => {
          const mine = inRange.filter((row) => row.priority === priority);
          const answered = mine.filter((row) => row.first_minutes !== null);
          return {
            priority,
            opened: mine.length,
            responded: answered.length,
            withinTarget: answered.filter((row) =>
              withinTarget(priority, row.first_minutes as number),
            ).length,
            targetMinutes: FIRST_RESPONSE_TARGET_MINUTES[priority],
          };
        }),
        firstResponse: {
          responded: responses.length,
          medianMinutes: quantile(0.5),
          p90Minutes: quantile(0.9),
          withinTargetBp: rateBp(within, responses.length),
        },
        resolution: {
          resolved: num(resolution?.resolved),
          medianHours: round1(resolution?.median ?? null),
          p90Hours: round1(resolution?.p90 ?? null),
        },
        complaints: {
          verified: complaints.filter((row) => row.complaint_outcome === 'VERIFIED').length,
          notVerified: complaints.filter((row) => row.complaint_outcome === 'NOT_VERIFIED').length,
          undecided: complaints.filter((row) => row.complaint_outcome === null).length,
        },
      };
    });
  }

  /** Review volume, averages, star distribution and dimensions. */
  async reviews(query: ReportFilters, now = new Date()): Promise<ReviewsReport> {
    const range = this.range(query, now, -1, 731, (to) => firstOfMonth(to, 11));
    const { start, end } = bounds(range, query.tz);
    const teacher = query.teacherId
      ? Prisma.sql`AND teacher_id = ${query.teacherId}::uuid`
      : Prisma.empty;
    return this.snapshot(async (tx) => {
      const [totals] = await tx.$queryRaw<Record<string, Big | number | null>[]>(Prisma.sql`
        SELECT
          count(*) FILTER (WHERE status = 'PUBLISHED') AS published,
          count(*) FILTER (WHERE status = 'HIDDEN') AS hidden,
          avg(rating) FILTER (WHERE status = 'PUBLISHED')::float8 AS average,
          avg(teaching_quality) FILTER (WHERE status = 'PUBLISHED')::float8 AS teaching_quality,
          avg(quran_knowledge) FILTER (WHERE status = 'PUBLISHED')::float8 AS quran_knowledge,
          avg(communication) FILTER (WHERE status = 'PUBLISHED')::float8 AS communication,
          avg(punctuality) FILTER (WHERE status = 'PUBLISHED')::float8 AS punctuality,
          avg(professionalism) FILTER (WHERE status = 'PUBLISHED')::float8 AS professionalism
        FROM reviews WHERE created_at >= ${start} AND created_at < ${end} ${teacher}`);
      const stars = await tx.$queryRaw<{ stars: number; n: Big }[]>(Prisma.sql`
        SELECT rating::int AS stars, count(*) AS n FROM reviews
        WHERE status = 'PUBLISHED' AND created_at >= ${start} AND created_at < ${end} ${teacher}
        GROUP BY 1`);
      const months = await tx.$queryRaw<
        { month: string; n: Big; average: number | null }[]
      >(Prisma.sql`
        SELECT to_char(created_at AT TIME ZONE ${query.tz}, 'YYYY-MM') AS month, count(*) AS n,
          avg(rating)::float8 AS average
        FROM reviews
        WHERE status = 'PUBLISHED' AND created_at >= ${start} AND created_at < ${end} ${teacher}
        GROUP BY 1`);
      const byMonth = new Map(months.map((m) => [m.month, m]));
      const avg = (key: string) => round1((totals?.[key] as number | null | undefined) ?? null);
      return {
        range: { ...range, timeZone: query.tz },
        published: num(totals?.published as Big),
        hidden: num(totals?.hidden as Big),
        average: avg('average'),
        distribution: [1, 2, 3, 4, 5].map((s) => ({
          stars: s,
          count: num(stars.find((row) => row.stars === s)?.n ?? 0),
        })),
        dimensions: {
          teachingQuality: avg('teaching_quality'),
          quranKnowledge: avg('quran_knowledge'),
          communication: avg('communication'),
          punctuality: avg('punctuality'),
          professionalism: avg('professionalism'),
        },
        byMonth: monthsIn(range).map((month) => ({
          month,
          count: num(byMonth.get(month)?.n ?? 0),
          average: round1(byMonth.get(month)?.average ?? null),
        })),
      };
    });
  }

  /** Per learner: attendance, assessments and certificates in the range. */
  async students(query: StudentsReportQuery, now = new Date()): Promise<StudentsReport> {
    const range = this.range(query, now, 89, 366);
    const { start, end } = bounds(range, query.tz);
    const filters = [
      Prisma.sql`sp.archived_at IS NULL`,
      ...(query.studentId ? [Prisma.sql`sp.id = ${query.studentId}::uuid`] : []),
      ...(query.country ? [Prisma.sql`u.country = ${query.country}`] : []),
      ...(query.specialization
        ? [Prisma.sql`sp.learning_objective::text = ${query.specialization}`]
        : []),
      ...(query.teacherId
        ? [
            Prisma.sql`EXISTS (SELECT 1 FROM bookings b WHERE b.student_id = sp.id AND b.teacher_id = ${query.teacherId}::uuid)`,
          ]
        : []),
      ...(query.packageId
        ? [
            Prisma.sql`EXISTS (SELECT 1 FROM bookings b WHERE b.student_id = sp.id AND b.package_id = ${query.packageId}::uuid)`,
          ]
        : []),
      ...(query.q ? [Prisma.sql`position(lower(${query.q}) IN lower(u.full_name)) > 0`] : []),
      ...(query.cursor ? [Prisma.sql`sp.id < ${query.cursor}::uuid`] : []),
    ];
    const rows = await this.snapshot((tx) =>
      tx.$queryRaw<
        {
          id: string;
          full_name: string;
          country: string | null;
          learning_objective: string;
          current_level: string;
          completed: Big;
          no_shows: Big;
          finalized: Big;
          submitted: Big;
          passed: Big;
          needs_revision: Big;
          last_assessment: Date | null;
          certificates: Big;
        }[]
      >(Prisma.sql`
        SELECT sp.id, u.full_name, u.country, sp.learning_objective::text AS learning_objective,
          sp.current_level::text AS current_level,
          s.completed, s.no_shows, s.finalized,
          a.submitted, a.passed, a.needs_revision, a.last_assessment,
          (SELECT count(*) FROM certificates c WHERE c.student_id = sp.id AND c.status = 'ISSUED') AS certificates
        FROM student_profiles sp
        JOIN users u ON u.id = sp.user_id
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE cs.status = 'COMPLETED') AS completed,
            count(*) FILTER (WHERE cs.status = 'STUDENT_NO_SHOW') AS no_shows,
            count(*) FILTER (WHERE cs.status IN ${FINALIZED}) AS finalized
          FROM class_sessions cs
          WHERE cs.student_id = sp.id AND cs.starts_at >= ${start} AND cs.starts_at < ${end}
        ) s
        CROSS JOIN LATERAL (
          SELECT count(*) AS submitted,
            count(*) FILTER (WHERE x.result = 'PASSED') AS passed,
            count(*) FILTER (WHERE x.result IN ('REPEAT_PARTIAL', 'REPEAT_COMPLETE', 'ADDITIONAL_ASSESSMENT')) AS needs_revision,
            max(x.submitted_at) AS last_assessment
          FROM assessments x
          WHERE x.student_id = sp.id AND x.submitted_at >= ${start} AND x.submitted_at < ${end}
        ) a
        WHERE ${Prisma.join(filters, ' AND ')}
        ORDER BY sp.id DESC
        LIMIT ${query.limit + 1}`),
    );
    const items = rows.slice(0, query.limit).map((row) => ({
      studentId: row.id,
      fullName: row.full_name,
      country: row.country,
      learningObjective:
        row.learning_objective as StudentsReport['items'][number]['learningObjective'],
      currentLevel: row.current_level,
      completed: num(row.completed),
      studentNoShows: num(row.no_shows),
      finalized: num(row.finalized),
      attendanceRateBp: rateBp(num(row.completed), num(row.finalized)),
      assessmentsSubmitted: num(row.submitted),
      passed: num(row.passed),
      needsRevision: num(row.needs_revision),
      lastAssessmentAt: row.last_assessment?.toISOString() ?? null,
      certificates: num(row.certificates),
    }));
    const last = items.at(-1);
    return {
      range: { ...range, timeZone: query.tz },
      items,
      nextCursor: rows.length > query.limit && last ? last.studentId : null,
    };
  }

  /** The business KPIs of PRD §31 over the last `days` days. */
  async kpis(tx: Tx, days = 30, now = new Date()): Promise<KpisView> {
    const since = new Date(now.getTime() - days * 86_400_000);
    const [row] = await tx.$queryRaw<Record<string, Big | number | null>[]>(Prisma.sql`
      SELECT
        (SELECT count(*) FROM booking_requests WHERE created_at >= ${since}) AS requests,
        (SELECT count(*) FROM booking_requests r JOIN bookings b ON b.request_id = r.id
          WHERE r.created_at >= ${since} AND b.confirmed_at IS NOT NULL) AS converted,
        (SELECT count(*) FILTER (WHERE first.status = 'COMPLETED') FROM (
          SELECT DISTINCT ON (cs.booking_id) cs.status, cs.starts_at FROM class_sessions cs
          WHERE cs.status NOT IN ('TENTATIVE', 'CANCELLED', 'RESCHEDULED')
          ORDER BY cs.booking_id, cs.starts_at
        ) first WHERE first.starts_at >= ${since} AND first.starts_at < ${now}
          AND first.status IN ${FINALIZED}) AS first_completed,
        (SELECT count(*) FROM (
          SELECT DISTINCT ON (cs.booking_id) cs.status, cs.starts_at FROM class_sessions cs
          WHERE cs.status NOT IN ('TENTATIVE', 'CANCELLED', 'RESCHEDULED')
          ORDER BY cs.booking_id, cs.starts_at
        ) first WHERE first.starts_at >= ${since} AND first.starts_at < ${now}
          AND first.status IN ${FINALIZED}) AS first_finalized,
        (SELECT count(*) FROM booking_periods p JOIN bookings b ON b.id = p.booking_id
          WHERE b.type = 'MONTHLY' AND p.status = 'PAID'
            AND p.ends_on >= ${since}::date AND p.ends_on < ${now}::date) AS renewals_due,
        (SELECT count(*) FROM booking_periods p JOIN bookings b ON b.id = p.booking_id
          WHERE b.type = 'MONTHLY' AND p.status = 'PAID'
            AND p.ends_on >= ${since}::date AND p.ends_on < ${now}::date
            AND EXISTS (SELECT 1 FROM booking_periods n WHERE n.booking_id = p.booking_id
              AND n.sequence = p.sequence + 1 AND n.status = 'PAID')) AS renewed,
        (SELECT sum(duration_minutes) FROM class_sessions
          WHERE starts_at >= ${since} AND starts_at < ${now} AND ${BOOKED}) AS booked_minutes,
        (SELECT avg(extract(epoch FROM verified_at - created_at) / 3600) FROM payments
          WHERE status = 'APPROVED' AND verified_at >= ${since})::float8 AS verify_hours,
        (SELECT count(*) FROM bookings WHERE status = 'COMPLETED' AND updated_at >= ${since}) AS completed_bookings,
        (SELECT count(*) FROM bookings WHERE status = 'CANCELLED' AND updated_at >= ${since}) AS cancelled_bookings,
        (SELECT count(*) FROM class_sessions WHERE starts_at >= ${since} AND starts_at < ${now}
          AND status IN ${FINALIZED}) AS finalized,
        (SELECT count(*) FROM class_sessions WHERE starts_at >= ${since} AND starts_at < ${now}
          AND status IN ('USTAD_NO_SHOW', 'BOTH_ABSENT')) AS teacher_no_shows,
        (SELECT avg(rating) FROM reviews WHERE status = 'PUBLISHED' AND created_at >= ${since})::float8 AS satisfaction`);
    const rules = await tx.availabilityRule.findMany({
      where: { teacher: { status: 'ACTIVE' } },
      select: { weekday: true, startMinute: true, endMinute: true },
    });
    const today = localDate(now, 'UTC');
    const available = availableMinutes(rules, { from: addDays(today, -(days - 1)), to: today });
    const revenue = await tx.$queryRaw<
      { currency: string; total: Big; students: Big }[]
    >(Prisma.sql`
      SELECT p.currency, sum(p.amount_minor) AS total, count(DISTINCT b.student_id) AS students
      FROM payments p
      JOIN invoices i ON i.id = p.invoice_id
      JOIN bookings b ON b.id = i.booking_id
      WHERE p.status = 'APPROVED' AND p.verified_at >= ${since}
      GROUP BY p.currency ORDER BY p.currency`);
    const v = (key: string) => num(row?.[key] as Big);
    return {
      days,
      bookingConversionBp: rateBp(v('converted'), v('requests')),
      firstClassAttendanceBp: rateBp(v('first_completed'), v('first_finalized')),
      monthlyRetentionBp: rateBp(v('renewed'), v('renewals_due')),
      teacherUtilizationBp: utilizationBp(v('booked_minutes'), available),
      averageVerifyHours: round1((row?.verify_hours as number | null) ?? null),
      averageRevenuePerStudent: revenue
        .filter((r) => num(r.students) > 0)
        .map((r) => ({
          currency: r.currency,
          amountMinor: Math.round(num(r.total) / num(r.students)),
        })),
      completionBp: rateBp(
        v('completed_bookings'),
        v('completed_bookings') + v('cancelled_bookings'),
      ),
      teacherNoShowBp: rateBp(v('teacher_no_shows'), v('finalized')),
      satisfaction: round1((row?.satisfaction as number | null) ?? null),
    };
  }

  /** Filters on a booking-like row aliased `alias` (bookings or booking_requests), `su` = learner user. */
  private bookingFilters(query: ReportFilters, alias: 'b' | 'r'): Prisma.Sql[] {
    const col = (name: string) => Prisma.raw(`${alias}.${name}`);
    return [
      ...(query.teacherId ? [Prisma.sql`${col('teacher_id')} = ${query.teacherId}::uuid`] : []),
      ...(query.studentId ? [Prisma.sql`${col('student_id')} = ${query.studentId}::uuid`] : []),
      ...(query.specialization
        ? [Prisma.sql`${col('specialization')}::text = ${query.specialization}`]
        : []),
      ...(query.packageId ? [Prisma.sql`${col('package_id')} = ${query.packageId}::uuid`] : []),
      ...(query.country ? [Prisma.sql`su.country = ${query.country}`] : []),
    ];
  }

  private range(
    query: ReportFilters,
    now: Date,
    defaultDaysBack: number,
    maxDays: number,
    defaultFrom?: (to: string) => string,
  ) {
    return resolveRange(query, localDate(now, query.tz), {
      defaultFrom: defaultFrom ?? ((to) => addDays(to, -defaultDaysBack)),
      maxDays,
    });
  }

  /** One consistent, read-only snapshot for every query of a report. */
  snapshot<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        return work(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
