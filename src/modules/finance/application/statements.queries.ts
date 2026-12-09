import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidInputError, NotFoundError } from '../../../common/errors/domain-error.js';
import { addDays, utcToZoned, zonedToUtc } from '../../../common/time/zoned.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade } from '../../identity/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { minorToDecimal, toCsv } from '../domain/csv.js';
import { PLATFORM_TIME_ZONE } from '../domain/settlement-cycle.js';
import type {
  PayerStatement,
  ReconciliationQuery,
  ReconciliationView,
  StatementQuery,
  TeacherStatement,
} from '../finance.contracts.js';
import { CreditsService } from './credits.service.js';

const CURRENCY = 'PKR';
const DAY_MS = 86_400_000;
const DEFAULT_DAYS = 90;
const MAX_DAYS = 366;
const MAX_LINES = 2000;

interface Window {
  readonly from: string;
  readonly to: string;
  readonly start: Date;
  /** Exclusive: local midnight after `to`. */
  readonly end: Date;
}

interface AccountTotalRow {
  account_id: string | null;
  in_minor: number;
  out_minor: number;
  line_count: number;
}

type PayerLine = PayerStatement['lines'][number];
type ReconciliationLine = ReconciliationView['lines'][number];

/**
 * Statements (PRD §20, §29): a payer's invoices, payments, refunds and class
 * credit, and an Ustad's earnings and payouts, for a date range in the
 * platform time zone, as JSON for print-ready pages and as CSV. Also the
 * per-account reconciliation finance matches against bank and wallet
 * statements (PRD §9).
 */
@Injectable()
export class StatementsQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
    private readonly teachers: TeachersFacade,
    private readonly credits: CreditsService,
  ) {}

  payerStatementMine(actor: Actor, query: StatementQuery): Promise<PayerStatement> {
    return this.payerStatement(actor.userId, query);
  }

  async teacherStatementMine(actor: Actor, query: StatementQuery): Promise<TeacherStatement> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    return this.teacherStatement(teacher.id, query);
  }

  async payerStatement(payerId: string, query: StatementQuery): Promise<PayerStatement> {
    const window = resolveWindow(query);
    const contacts = await this.identity.findContacts([payerId]);
    const payer = contacts.get(payerId);
    if (!payer) {
      throw new NotFoundError('user-not-found', 'The user does not exist.');
    }
    const between = { gte: window.start, lt: window.end };
    const [invoices, payments, refunds, credits, balance] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { payerId, createdAt: between, status: { not: 'VOID' } },
        orderBy: { createdAt: 'asc' },
        take: MAX_LINES,
      }),
      this.prisma.payment.findMany({
        where: { payerId, status: 'APPROVED', verifiedAt: between },
        include: { invoice: { select: { number: true } } },
        orderBy: { verifiedAt: 'asc' },
        take: MAX_LINES,
      }),
      this.prisma.refund.findMany({
        where: { invoice: { payerId }, status: 'PAID', paidAt: between },
        include: { invoice: { select: { number: true } } },
        orderBy: { paidAt: 'asc' },
        take: MAX_LINES,
      }),
      this.prisma.creditEntry.findMany({
        where: { payerId, createdAt: between },
        orderBy: { createdAt: 'asc' },
        take: MAX_LINES,
      }),
      this.credits.balance(payerId),
    ]);
    const numbers = new Map(invoices.map((invoice) => [invoice.id, invoice.number]));
    const lines: PayerLine[] = [
      ...invoices.map((invoice): PayerLine => ({
        at: invoice.createdAt.toISOString(),
        type: 'INVOICE',
        reference: invoice.number,
        description: invoice.description,
        amountMinor: invoice.totalMinor,
        status: invoice.status,
      })),
      ...payments.map((payment): PayerLine => ({
        at: (payment.verifiedAt ?? payment.paidAt).toISOString(),
        type: 'PAYMENT',
        reference: payment.transactionRef,
        description: `Payment for ${payment.invoice.number} (${payment.method})`,
        amountMinor: payment.receivedAmountMinor ?? payment.amountMinor,
        status: payment.status,
      })),
      ...refunds.map((refund): PayerLine => ({
        at: (refund.paidAt ?? refund.createdAt).toISOString(),
        type: 'REFUND',
        reference: refund.reference ?? refund.id,
        description: `Refund on ${refund.invoice.number}`,
        amountMinor: refund.amountMinor,
        status: refund.status,
      })),
      ...credits.map((entry): PayerLine => ({
        at: entry.createdAt.toISOString(),
        type: entry.kind === 'APPLIED' ? 'CREDIT_USED' : 'CREDIT',
        reference: entry.invoiceId ? (numbers.get(entry.invoiceId) ?? entry.id) : entry.id,
        description: entry.note ?? entry.kind,
        amountMinor: Math.abs(entry.amountMinor),
        status: entry.kind,
      })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    const sum = (type: PayerLine['type']) =>
      lines
        .filter((line) => line.type === type)
        .reduce((total, line) => total + line.amountMinor, 0);
    return {
      payer: { id: payer.id, fullName: payer.fullName, email: payer.email },
      from: window.from,
      to: window.to,
      timeZone: PLATFORM_TIME_ZONE,
      currency: CURRENCY,
      generatedAt: new Date().toISOString(),
      lines,
      totals: {
        invoicedMinor: sum('INVOICE'),
        paidMinor: sum('PAYMENT'),
        refundedMinor: sum('REFUND'),
        creditIssuedMinor: sum('CREDIT'),
        creditUsedMinor: sum('CREDIT_USED'),
        creditBalanceMinor: balance,
      },
    };
  }

  async teacherStatement(teacherId: string, query: StatementQuery): Promise<TeacherStatement> {
    const window = resolveWindow(query);
    const teacher = await this.teachers.findSummary(teacherId);
    if (!teacher) {
      throw new NotFoundError('teacher-not-found', 'The Ustad does not exist.');
    }
    const between = { gte: window.start, lt: window.end };
    const [earnings, payouts] = await Promise.all([
      this.prisma.teacherEarning.findMany({
        where: { teacherId, createdAt: between },
        include: { session: { select: { startsAt: true } } },
        orderBy: { createdAt: 'asc' },
        take: MAX_LINES,
      }),
      this.prisma.payout.findMany({
        where: { teacherId, createdAt: between },
        orderBy: { createdAt: 'asc' },
        take: MAX_LINES,
      }),
    ]);
    const counted = earnings.filter((earning) => earning.status !== 'REVERSED');
    const total = (rows: typeof counted, pick: (row: (typeof counted)[number]) => number) =>
      rows.reduce((sum, row) => sum + pick(row), 0);
    const sessions = counted.filter((earning) => earning.kind === 'SESSION');
    const adjustments = counted.filter((earning) => earning.kind === 'ADJUSTMENT');
    return {
      teacher: { id: teacher.id, displayName: teacher.displayName },
      from: window.from,
      to: window.to,
      timeZone: PLATFORM_TIME_ZONE,
      currency: CURRENCY,
      generatedAt: new Date().toISOString(),
      earnings: earnings.map((earning) => ({
        id: earning.id,
        kind: earning.kind,
        at: earning.createdAt.toISOString(),
        sessionId: earning.sessionId,
        classAt: earning.session ? earning.session.startsAt.toISOString() : null,
        grossMinor: earning.grossMinor,
        commissionMinor: earning.commissionMinor,
        netMinor: earning.netMinor,
        status: earning.status,
      })),
      payouts: payouts.map((payout) => ({
        id: payout.id,
        at: payout.createdAt.toISOString(),
        amountMinor: payout.amountMinor,
        status: payout.status,
        reference: payout.reference,
        paidAt: payout.paidAt ? payout.paidAt.toISOString() : null,
      })),
      totals: {
        grossMinor: total(sessions, (row) => row.grossMinor),
        commissionMinor: total(sessions, (row) => row.commissionMinor),
        netMinor: total(counted, (row) => row.netMinor),
        adjustmentsMinor: total(adjustments, (row) => row.netMinor),
        paidOutMinor: payouts
          .filter((payout) => payout.status === 'PAID')
          .reduce((sum, payout) => sum + payout.amountMinor, 0),
      },
    };
  }

  /**
   * Money in (approved payments) and out (paid refunds and payouts) per
   * platform payment account, for matching against the account's own
   * statement. Money recorded without an account forms the unmatched group.
   */
  async reconciliation(query: ReconciliationQuery): Promise<ReconciliationView> {
    const window = resolveWindow(query);
    const account = query.paymentAccountId ?? null;
    const [totals, payments, refunds, payouts, accounts] = await Promise.all([
      this.prisma.$queryRaw<AccountTotalRow[]>`
        SELECT account_id,
               COALESCE(SUM(amount) FILTER (WHERE amount > 0), 0)::int AS in_minor,
               COALESCE(-SUM(amount) FILTER (WHERE amount < 0), 0)::int AS out_minor,
               COUNT(*)::int AS line_count
        FROM (
          SELECT payment_account_id AS account_id,
                 COALESCE(received_amount_minor, amount_minor) AS amount
          FROM payments
          WHERE status = 'APPROVED' AND verified_at >= ${window.start} AND verified_at < ${window.end}
          UNION ALL
          SELECT paid_from_account_id, -amount_minor FROM refunds
          WHERE status = 'PAID' AND paid_at >= ${window.start} AND paid_at < ${window.end}
          UNION ALL
          SELECT paid_from_account_id, -amount_minor FROM payouts
          WHERE status = 'PAID' AND paid_at >= ${window.start} AND paid_at < ${window.end}
        ) moves
        WHERE ${account}::uuid IS NULL OR account_id = ${account}::uuid
        GROUP BY account_id
      `,
      this.prisma.payment.findMany({
        where: {
          status: 'APPROVED',
          verifiedAt: { gte: window.start, lt: window.end },
          ...(account ? { paymentAccountId: account } : {}),
        },
        include: { invoice: { select: { number: true } } },
        orderBy: { verifiedAt: 'asc' },
        take: MAX_LINES + 1,
      }),
      this.prisma.refund.findMany({
        where: {
          status: 'PAID',
          paidAt: { gte: window.start, lt: window.end },
          ...(account ? { paidFromAccountId: account } : {}),
        },
        include: { invoice: { select: { number: true, payerId: true } } },
        orderBy: { paidAt: 'asc' },
        take: MAX_LINES + 1,
      }),
      this.prisma.payout.findMany({
        where: {
          status: 'PAID',
          paidAt: { gte: window.start, lt: window.end },
          ...(account ? { paidFromAccountId: account } : {}),
        },
        orderBy: { paidAt: 'asc' },
        take: MAX_LINES + 1,
      }),
      this.prisma.paymentAccount.findMany({ select: { id: true, title: true, method: true } }),
    ]);
    const [contacts, teachers] = await Promise.all([
      this.identity.findContacts([
        ...new Set([
          ...payments.map((payment) => payment.payerId),
          ...refunds.map((refund) => refund.invoice.payerId),
        ]),
      ]),
      this.teachers.findSummaries(payouts.map((payout) => payout.teacherId)),
    ]);
    const all: ReconciliationLine[] = [
      ...payments.map((payment): ReconciliationLine => ({
        type: 'PAYMENT',
        id: payment.id,
        at: (payment.verifiedAt ?? payment.paidAt).toISOString(),
        amountMinor: payment.receivedAmountMinor ?? payment.amountMinor,
        currency: payment.currency,
        method: payment.method,
        reference: payment.statementRef ?? payment.transactionRef,
        counterparty: contacts.get(payment.payerId)?.fullName ?? null,
        documentNumber: payment.invoice.number,
        paymentAccountId: payment.paymentAccountId,
      })),
      ...refunds.map((refund): ReconciliationLine => ({
        type: 'REFUND',
        id: refund.id,
        at: (refund.paidAt ?? refund.createdAt).toISOString(),
        amountMinor: -refund.amountMinor,
        currency: refund.currency,
        method: refund.method,
        reference: refund.reference,
        counterparty: contacts.get(refund.invoice.payerId)?.fullName ?? null,
        documentNumber: refund.invoice.number,
        paymentAccountId: refund.paidFromAccountId,
      })),
      ...payouts.map((payout): ReconciliationLine => ({
        type: 'PAYOUT',
        id: payout.id,
        at: (payout.paidAt ?? payout.createdAt).toISOString(),
        amountMinor: -payout.amountMinor,
        currency: payout.currency,
        method: null,
        reference: payout.reference,
        counterparty: teachers.get(payout.teacherId)?.displayName ?? null,
        documentNumber: null,
        paymentAccountId: payout.paidFromAccountId,
      })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    const byId = new Map(accounts.map((row) => [row.id, row]));
    return {
      from: window.from,
      to: window.to,
      timeZone: PLATFORM_TIME_ZONE,
      accounts: totals
        .map((row) => {
          const known = row.account_id ? byId.get(row.account_id) : undefined;
          return {
            paymentAccountId: row.account_id,
            title: known?.title ?? null,
            method: known?.method ?? null,
            inMinor: row.in_minor,
            outMinor: row.out_minor,
            netMinor: row.in_minor - row.out_minor,
            lineCount: row.line_count,
          };
        })
        .sort((a, b) => (a.title ?? '￿').localeCompare(b.title ?? '￿')),
      lines: all.slice(0, MAX_LINES),
      truncated: all.length > MAX_LINES,
    };
  }
}

/** CSV of a payer statement: one row per line, amounts as decimals. */
export function payerStatementCsv(statement: PayerStatement): string {
  return toCsv(
    ['Date', 'Type', 'Reference', 'Description', 'Amount', 'Currency', 'Status'],
    statement.lines.map((line) => [
      line.at,
      line.type,
      line.reference,
      line.description,
      minorToDecimal(line.amountMinor),
      statement.currency,
      line.status,
    ]),
  );
}

/** CSV of an Ustad statement: earnings, then payouts. */
export function teacherStatementCsv(statement: TeacherStatement): string {
  return toCsv(
    ['Date', 'Type', 'Class at', 'Gross', 'Commission', 'Net', 'Currency', 'Status', 'Reference'],
    [
      ...statement.earnings.map((earning) => [
        earning.at,
        earning.kind === 'SESSION' ? 'EARNING' : 'ADJUSTMENT',
        earning.classAt,
        minorToDecimal(earning.grossMinor),
        minorToDecimal(earning.commissionMinor),
        minorToDecimal(earning.netMinor),
        statement.currency,
        earning.status,
        earning.sessionId,
      ]),
      ...statement.payouts.map((payout) => [
        payout.at,
        'PAYOUT',
        null,
        null,
        null,
        minorToDecimal(-payout.amountMinor),
        statement.currency,
        payout.status,
        payout.reference,
      ]),
    ],
  );
}

/** CSV of a reconciliation: one row per money movement. */
export function reconciliationCsv(view: ReconciliationView): string {
  return toCsv(
    [
      'Date',
      'Type',
      'Amount',
      'Currency',
      'Method',
      'Reference',
      'Counterparty',
      'Document',
      'Account',
    ],
    view.lines.map((line) => [
      line.at,
      line.type,
      minorToDecimal(line.amountMinor),
      line.currency,
      line.method,
      line.reference,
      line.counterparty,
      line.documentNumber,
      line.paymentAccountId ?? 'UNMATCHED',
    ]),
  );
}

/** Inclusive local dates; defaults to the last 90 days. */
function resolveWindow(query: { from?: string | undefined; to?: string | undefined }): Window {
  const today = utcToZoned(new Date(), PLATFORM_TIME_ZONE).date;
  const to = query.to ?? today;
  const from = query.from ?? addDays(to, -(DEFAULT_DAYS - 1));
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (days < 1 || days > MAX_DAYS) {
    throw new InvalidInputError(
      'statement-range-invalid',
      `Pick a range of 1 to ${MAX_DAYS} days, the start not after the end.`,
      { maxDays: MAX_DAYS },
    );
  }
  return {
    from,
    to,
    start: zonedToUtc(from, 0, PLATFORM_TIME_ZONE),
    end: zonedToUtc(addDays(to, 1), 0, PLATFORM_TIME_ZONE),
  };
}
