import { Injectable } from '@nestjs/common';
import { type CsvCell, minorToDecimal, toCsv } from '../../../common/csv/csv.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { addDays, localDate, resolveRange } from '../domain/report-range.js';
import type { ExportQuery } from '../insights.contracts.js';
import { bounds } from './reports.queries.js';

/** Most rows one export returns; narrow the dates for more. */
export const EXPORT_ROW_LIMIT = 10_000;

export const EXPORT_KINDS = [
  'payments',
  'invoices',
  'payouts',
  'bookings',
  'learners',
  'ustads',
  'tickets',
  'reviews',
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

type Row = Record<string, unknown>;
const iso = (value: unknown): CsvCell => (value instanceof Date ? value.toISOString() : null);
const money = (value: unknown): CsvCell =>
  value === null || value === undefined ? null : minorToDecimal(Number(value));
const text = (value: unknown): CsvCell =>
  value === null || value === undefined ? null : String(value as string | number);

interface ExportSpec {
  readonly sql: (where: (alias: string) => Prisma.Sql) => Prisma.Sql;
  readonly header: readonly string[];
  readonly row: (r: Row) => CsvCell[];
}

/**
 * CSV exports of the main admin lists (PRD §31). Read-only SQL over other
 * modules' tables, same documented exception as ReportsQueries. Rows are
 * those created in the date range, newest first, capped at EXPORT_ROW_LIMIT.
 */
const SPECS: Record<ExportKind, ExportSpec> = {
  payments: {
    sql: (w) => Prisma.sql`
      SELECT p.id, p.created_at, p.status::text AS status, p.method::text AS method, p.currency,
        p.amount_minor, p.received_amount_minor, p.transaction_ref, i.number AS invoice, u.full_name AS payer,
        p.verified_at, p.rejection_reason
      FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN users u ON u.id = p.payer_id
      WHERE ${w('p')}`,
    header: [
      'id',
      'created_at',
      'status',
      'method',
      'currency',
      'amount',
      'received',
      'transaction_ref',
      'invoice',
      'payer',
      'verified_at',
      'rejection_reason',
    ],
    row: (r) => [
      text(r.id),
      iso(r.created_at),
      text(r.status),
      text(r.method),
      text(r.currency),
      money(r.amount_minor),
      money(r.received_amount_minor),
      text(r.transaction_ref),
      text(r.invoice),
      text(r.payer),
      iso(r.verified_at),
      text(r.rejection_reason),
    ],
  },
  invoices: {
    sql: (w) => Prisma.sql`
      SELECT i.number, i.created_at, i.status::text AS status, i.currency, i.subtotal_minor, i.discount_minor,
        i.total_minor, i.refunded_minor, u.full_name AS payer, t.display_name AS ustad, i.due_at, i.paid_at
      FROM invoices i JOIN users u ON u.id = i.payer_id LEFT JOIN teacher_profiles t ON t.id = i.teacher_id
      WHERE ${w('i')}`,
    header: [
      'number',
      'created_at',
      'status',
      'currency',
      'subtotal',
      'discount',
      'total',
      'refunded',
      'payer',
      'ustad',
      'due_at',
      'paid_at',
    ],
    row: (r) => [
      text(r.number),
      iso(r.created_at),
      text(r.status),
      text(r.currency),
      money(r.subtotal_minor),
      money(r.discount_minor),
      money(r.total_minor),
      money(r.refunded_minor),
      text(r.payer),
      text(r.ustad),
      iso(r.due_at),
      iso(r.paid_at),
    ],
  },
  payouts: {
    sql: (w) => Prisma.sql`
      SELECT po.id, po.created_at, po.status::text AS status, po.currency, po.amount_minor,
        t.display_name AS ustad, po.cycle_key, po.decided_at, po.paid_at, po.reference
      FROM payouts po JOIN teacher_profiles t ON t.id = po.teacher_id
      WHERE ${w('po')}`,
    header: [
      'id',
      'created_at',
      'status',
      'currency',
      'amount',
      'ustad',
      'cycle',
      'decided_at',
      'paid_at',
      'reference',
    ],
    row: (r) => [
      text(r.id),
      iso(r.created_at),
      text(r.status),
      text(r.currency),
      money(r.amount_minor),
      text(r.ustad),
      text(r.cycle_key),
      iso(r.decided_at),
      iso(r.paid_at),
      text(r.reference),
    ],
  },
  bookings: {
    sql: (w) => Prisma.sql`
      SELECT b.id, b.created_at, b.status::text AS status, b.type::text AS type, b.specialization::text AS course,
        su.full_name AS learner, pu.full_name AS payer, t.display_name AS ustad, b.sessions_per_week,
        b.duration_minutes, b.start_date, b.confirmed_at, b.cancelled_at
      FROM bookings b
      JOIN student_profiles sp ON sp.id = b.student_id JOIN users su ON su.id = sp.user_id
      JOIN users pu ON pu.id = b.payer_id JOIN teacher_profiles t ON t.id = b.teacher_id
      WHERE ${w('b')}`,
    header: [
      'id',
      'created_at',
      'status',
      'type',
      'course',
      'learner',
      'payer',
      'ustad',
      'sessions_per_week',
      'minutes',
      'start_date',
      'confirmed_at',
      'cancelled_at',
    ],
    row: (r) => [
      text(r.id),
      iso(r.created_at),
      text(r.status),
      text(r.type),
      text(r.course),
      text(r.learner),
      text(r.payer),
      text(r.ustad),
      text(r.sessions_per_week),
      text(r.duration_minutes),
      r.start_date instanceof Date ? r.start_date.toISOString().slice(0, 10) : null,
      iso(r.confirmed_at),
      iso(r.cancelled_at),
    ],
  },
  learners: {
    sql: (w) => Prisma.sql`
      SELECT sp.id, sp.created_at, u.full_name, u.country, u.city, sp.learning_objective::text AS course,
        sp.current_level::text AS level, u.status::text AS status, u.onboarded_at
      FROM student_profiles sp JOIN users u ON u.id = sp.user_id
      WHERE ${w('sp')}`,
    header: [
      'id',
      'created_at',
      'name',
      'country',
      'city',
      'course',
      'level',
      'account_status',
      'onboarded_at',
    ],
    row: (r) => [
      text(r.id),
      iso(r.created_at),
      text(r.full_name),
      text(r.country),
      text(r.city),
      text(r.course),
      text(r.level),
      text(r.status),
      iso(r.onboarded_at),
    ],
  },
  ustads: {
    sql: (w) => Prisma.sql`
      SELECT t.id, t.created_at, t.display_name, t.status::text AS status, t.rank::text AS rank,
        array_to_string(t.specializations::text[], ' ') AS courses, t.currency, t.monthly_rate_minor,
        t.rating_sum, t.rating_count, t.completed_classes, t.active_students, q.score AS quality_score
      FROM teacher_profiles t LEFT JOIN teacher_quality_scores q ON q.teacher_id = t.id
      WHERE ${w('t')} AND t.status <> 'APPLICANT'`,
    header: [
      'id',
      'created_at',
      'name',
      'status',
      'rank',
      'courses',
      'currency',
      'monthly_rate',
      'rating',
      'reviews',
      'completed_classes',
      'active_students',
      'quality_score',
    ],
    row: (r) => [
      text(r.id),
      iso(r.created_at),
      text(r.display_name),
      text(r.status),
      text(r.rank),
      text(r.courses),
      text(r.currency),
      money(r.monthly_rate_minor),
      Number(r.rating_count) > 0
        ? (Number(r.rating_sum) / Number(r.rating_count)).toFixed(2)
        : null,
      text(r.rating_count),
      text(r.completed_classes),
      text(r.active_students),
      text(r.quality_score),
    ],
  },
  tickets: {
    sql: (w) => Prisma.sql`
      SELECT tk.number, tk.created_at, tk.category::text AS category, tk.priority::text AS priority,
        tk.status::text AS status, tk.subject, u.full_name AS requester, a.full_name AS assignee,
        tk.resolved_at, tk.complaint_outcome::text AS complaint_outcome
      FROM tickets tk JOIN users u ON u.id = tk.requester_id LEFT JOIN users a ON a.id = tk.assignee_id
      WHERE ${w('tk')}`,
    header: [
      'number',
      'created_at',
      'category',
      'priority',
      'status',
      'subject',
      'requester',
      'assignee',
      'resolved_at',
      'complaint_outcome',
    ],
    row: (r) => [
      text(r.number),
      iso(r.created_at),
      text(r.category),
      text(r.priority),
      text(r.status),
      text(r.subject),
      text(r.requester),
      text(r.assignee),
      iso(r.resolved_at),
      text(r.complaint_outcome),
    ],
  },
  reviews: {
    sql: (w) => Prisma.sql`
      SELECT rv.id, rv.created_at, rv.status::text AS status, t.display_name AS ustad, rv.rating,
        rv.teaching_quality, rv.quran_knowledge, rv.communication, rv.punctuality, rv.professionalism, rv.comment
      FROM reviews rv JOIN teacher_profiles t ON t.id = rv.teacher_id
      WHERE ${w('rv')}`,
    header: [
      'id',
      'created_at',
      'status',
      'ustad',
      'rating',
      'teaching_quality',
      'quran_knowledge',
      'communication',
      'punctuality',
      'professionalism',
      'comment',
    ],
    row: (r) => [
      text(r.id),
      iso(r.created_at),
      text(r.status),
      text(r.ustad),
      text(r.rating),
      text(r.teaching_quality),
      text(r.quran_knowledge),
      text(r.communication),
      text(r.punctuality),
      text(r.professionalism),
      text(r.comment),
    ],
  },
};

@Injectable()
export class ExportsQueries {
  constructor(private readonly prisma: PrismaService) {}

  /** CSV of one admin list. `hideSafeguarding` drops child-safety tickets. */
  async csv(
    kind: ExportKind,
    query: ExportQuery,
    options: { hideSafeguarding: boolean },
    now = new Date(),
  ): Promise<{ csv: string; rows: number }> {
    const range = resolveRange(query, localDate(now, query.tz), {
      defaultFrom: (to) => addDays(to, -89),
      maxDays: 731,
    });
    const { start, end } = bounds(range, query.tz);
    const spec = SPECS[kind];
    const where = (alias: string) => {
      const col = Prisma.raw(`${alias}.created_at`);
      const hide =
        kind === 'tickets' && options.hideSafeguarding
          ? Prisma.sql`AND ${Prisma.raw(alias)}.category <> 'CHILD_SAFETY'`
          : Prisma.empty;
      return Prisma.sql`${col} >= ${start} AND ${col} < ${end} ${hide}`;
    };
    const rows = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        return tx.$queryRaw<Row[]>(Prisma.sql`
          SELECT * FROM (${spec.sql(where)}) x ORDER BY x.created_at DESC LIMIT ${EXPORT_ROW_LIMIT}`);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return { csv: toCsv(spec.header, rows.map(spec.row)), rows: rows.length };
  }
}
