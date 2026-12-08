import { Injectable, Logger } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Invoice, Payment, Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { isUniqueViolation, postgresCode } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';
import { PAYABLE_STATUSES } from '../domain/invoice-rules.js';
import { paymentReceivedJournal } from '../domain/journals.js';
import type {
  AdminPaymentDetailView,
  AdminPaymentView,
  AdminPaymentListQuery,
  PaymentListQuery,
  PaymentView,
  SubmitProofBody,
  VerifyPaymentBody,
} from '../finance.contracts.js';
import { LedgerWriter } from '../infrastructure/ledger.writer.js';
import { toPaymentView } from './views.js';

const PROOF_URL_TTL_SECONDS = 5 * 60;
/** A payment date this far in the future is a typo or a clock problem. */
const FUTURE_TOLERANCE_MS = 10 * 60 * 1000;
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const ESCALATION_BATCH = 100;

const withInvoice = {
  invoice: {
    select: {
      id: true,
      number: true,
      totalMinor: true,
      creditAppliedMinor: true,
      currency: true,
      status: true,
    },
  },
} satisfies Prisma.PaymentInclude;
type PaymentWithInvoice = Prisma.PaymentGetPayload<{ include: typeof withInvoice }>;

/**
 * Separation of duties: finance staff never decide a payment they made
 * themselves, so nobody can mark their own invoice paid.
 */
function assertNotOwnPayment(actor: Actor, payment: Pick<Payment, 'payerId'>): void {
  if (payment.payerId === actor.userId) {
    throw new ForbiddenError(
      'own-payment',
      'You cannot verify or reject your own payment. Ask another finance colleague.',
    );
  }
}

/** Manual payments with proof, verified by finance (PRD §9, ARCHITECTURE §5.5). */
@Injectable()
export class PaymentsUseCases {
  private readonly logger = new Logger(PaymentsUseCases.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageFacade,
    private readonly identity: IdentityFacade,
    private readonly ledger: LedgerWriter,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly settings: SettingsFacade,
  ) {}

  /** `POST /payments/proof`: the payer reports a transfer with its screenshot or receipt. */
  async submitProof(actor: Actor, body: SubmitProofBody): Promise<PaymentView> {
    const now = Date.now();
    if (body.paidAt.getTime() > now + FUTURE_TOLERANCE_MS) {
      throw new InvalidInputError('paid-at-in-future', 'The payment date is in the future.');
    }
    if (body.paidAt.getTime() < now - MAX_AGE_MS) {
      throw new InvalidInputError('paid-at-too-old', 'The payment date is too far in the past.');
    }
    const invoice = await this.prisma.invoice.findUnique({ where: { id: body.invoiceId } });
    if (!invoice || invoice.payerId !== actor.userId) {
      throw new NotFoundError('invoice-not-found', 'The invoice does not exist.');
    }
    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      throw new InvalidStateError(
        invoice.status === 'PENDING_VERIFICATION'
          ? 'payment-already-submitted'
          : 'invoice-not-payable',
        invoice.status === 'PENDING_VERIFICATION'
          ? 'A payment for this invoice is already waiting for verification.'
          : 'This invoice cannot be paid.',
        { status: invoice.status },
      );
    }
    const due = invoice.totalMinor - invoice.creditAppliedMinor;
    if (body.amountMinor !== due) {
      throw new InvalidInputError('amount-mismatch', 'Pay the exact invoice amount.', {
        expectedMinor: due,
      });
    }
    if (body.paymentAccountId) {
      await this.requireAccount(body.paymentAccountId, true);
    }
    const file = await this.storage.requireAttachable(
      body.proofFileId,
      actor.userId,
      'PAYMENT_PROOF',
    );
    const duplicateProofOf = file.checksumSha256
      ? await this.paymentsWithProofHash(file.checksumSha256)
      : [];

    try {
      const payment = await this.prisma.$transaction(async (tx) => {
        // Claim the invoice first: a concurrent submission waits on the row and then fails.
        await this.moveInvoice(tx, invoice, [...PAYABLE_STATUSES], {
          status: 'PENDING_VERIFICATION',
        });
        const created = await tx.payment.create({
          data: {
            invoiceId: invoice.id,
            payerId: actor.userId,
            method: body.method,
            transactionRef: body.transactionRef,
            amountMinor: body.amountMinor,
            currency: invoice.currency,
            paidAt: body.paidAt,
            proofFileId: file.id,
            duplicateProofOf,
            payerNote: body.note || null,
            paymentAccountId: body.paymentAccountId ?? null,
          },
        });
        await this.events.publish(tx, 'payment.submitted', {
          paymentId: created.id,
          invoiceId: invoice.id,
          payerId: actor.userId,
        });
        await this.record(actor.userId, 'payment.submitted', created.id, tx, {
          invoiceId: invoice.id,
          method: body.method,
          duplicateProof: duplicateProofOf.length > 0,
        });
        return created;
      });
      if (duplicateProofOf.length > 0) {
        this.logger.warn({ paymentId: payment.id, duplicateProofOf }, 'Payment proof reused');
      }
      return toPaymentView(payment);
    } catch (error) {
      const text = describeError(error);
      if (text.includes('payments_one_pending_per_invoice')) {
        throw new ConflictError(
          'payment-already-submitted',
          'A payment for this invoice is already waiting for verification.',
        );
      }
      if (
        isUniqueViolation(error) ||
        text.includes('payments_unique_transaction') ||
        postgresCode(error) === '23505'
      ) {
        throw new ConflictError(
          'transaction-already-used',
          'This transaction ID was already submitted for a payment.',
        );
      }
      throw error;
    }
  }

  async listMine(actor: Actor, query: PaymentListQuery): Promise<Page<PaymentView>> {
    const rows = await this.prisma.payment.findMany({
      where: {
        payerId: actor.userId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toPaymentView), nextCursor: page.nextCursor };
  }

  /** Verification queue, oldest first so nothing waits forever. */
  async listAdmin(query: AdminPaymentListQuery): Promise<Page<AdminPaymentView>> {
    // A search looks through every status unless one is chosen.
    const status = query.status ?? (query.q ? undefined : 'PENDING_VERIFICATION');
    const search: Prisma.PaymentWhereInput = query.q
      ? {
          OR: [
            { transactionRef: { contains: query.q, mode: 'insensitive' } },
            { invoice: { number: { contains: query.q, mode: 'insensitive' } } },
            { payerId: { in: await this.identity.findUserIdsMatching(query.q) } },
          ],
        }
      : {};
    const rows = await this.prisma.payment.findMany({
      where: {
        ...(status ? { status } : {}),
        ...search,
        ...(query.cursor ? { id: { gt: query.cursor } } : {}),
      },
      include: withInvoice,
      orderBy: { id: 'asc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const contacts = await this.identity.findContacts(page.items.map((row) => row.payerId));
    return {
      items: page.items.map((row) => toAdminView(row, contacts.get(row.payerId))),
      nextCursor: page.nextCursor,
    };
  }

  /** Detail with a short-lived proof link. Every view is audited (PRD §28). */
  async getAdmin(actor: Actor, paymentId: string): Promise<AdminPaymentDetailView> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: withInvoice,
    });
    if (!payment) {
      throw new NotFoundError('payment-not-found', 'The payment does not exist.');
    }
    const [contacts, account, bookingWarning] = await Promise.all([
      this.identity.findContacts([payment.payerId]),
      payment.paymentAccountId
        ? this.prisma.paymentAccount.findUnique({
            where: { id: payment.paymentAccountId },
            select: { id: true, title: true, method: true },
          })
        : null,
      payment.status === 'PENDING_VERIFICATION' ? this.bookingWarning(payment.invoiceId) : null,
    ]);
    let proofUrl: string | null = null;
    try {
      proofUrl = await this.storage.downloadUrl(payment.proofFileId, PROOF_URL_TTL_SECONDS);
      await this.record(actor.userId, 'payment.proof_viewed', payment.id, this.prisma, {});
    } catch (error) {
      if (!(error instanceof InvalidStateError)) {
        throw error;
      }
      // Still being scanned: show the payment without a link.
    }
    return {
      ...toAdminView(payment, contacts.get(payment.payerId)),
      proofUrl,
      paymentAccount: account ?? null,
      escalatedAt: payment.escalatedAt ? payment.escalatedAt.toISOString() : null,
      bookingWarning,
    };
  }

  /**
   * Why verifying would not simply confirm classes (PRD §9): the period was
   * released or cancelled (the money then needs a refund or credit), or the
   * first held class already started. Reads booking state read-only.
   */
  private async bookingWarning(
    invoiceId: string,
  ): Promise<AdminPaymentDetailView['bookingWarning']> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      select: {
        periodId: true,
        booking: { select: { id: true, status: true } },
        period: { select: { status: true } },
      },
    });
    if (!invoice?.booking) {
      return null;
    }
    const released =
      invoice.period?.status === 'CANCELLED' ||
      invoice.booking.status === 'EXPIRED' ||
      invoice.booking.status === 'CANCELLED';
    const first = invoice.periodId
      ? await this.prisma.classSession.findFirst({
          where: { periodId: invoice.periodId, status: 'TENTATIVE' },
          orderBy: { startsAt: 'asc' },
          select: { startsAt: true },
        })
      : null;
    const passed = first !== null && first.startsAt.getTime() <= Date.now();
    if (!released && !passed) {
      return null;
    }
    return {
      code: released ? 'booking-released' : 'first-class-passed',
      bookingId: invoice.booking.id,
      bookingStatus: invoice.booking.status,
      periodStatus: invoice.period?.status ?? null,
      firstClassAt: first ? first.startsAt.toISOString() : null,
    };
  }

  /**
   * Job: payments waiting longer than `finance.verificationSlaHours`, or
   * whose first held class is within `finance.firstClassAlertHours`, alert
   * the verification staff once (PRD §9 SLA).
   */
  async escalateOverdue(): Promise<number> {
    const [slaHours, alertHours] = await Promise.all([
      this.settings.get('finance.verificationSlaHours'),
      this.settings.get('finance.firstClassAlertHours'),
    ]);
    const now = Date.now();
    const slaCutoff = new Date(now - slaHours * HOUR_MS);
    const alertCutoff = new Date(now + alertHours * HOUR_MS);
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        invoice_id: string;
        number: string;
        amount_minor: number;
        payer_id: string;
        first_class_at: Date | null;
      }[]
    >`
      SELECT p.id, p.invoice_id, i.number, p.amount_minor, p.payer_id,
             first.starts_at AS first_class_at
      FROM payments p
      JOIN invoices i ON i.id = p.invoice_id
      LEFT JOIN LATERAL (
        SELECT MIN(cs.starts_at) AS starts_at FROM class_sessions cs
        WHERE i.period_id IS NOT NULL AND cs.period_id = i.period_id AND cs.status = 'TENTATIVE'
      ) first ON true
      WHERE p.status = 'PENDING_VERIFICATION' AND p.escalated_at IS NULL
        AND (p.created_at < ${slaCutoff} OR first.starts_at < ${alertCutoff})
      ORDER BY p.created_at
      LIMIT ${ESCALATION_BATCH}
    `;
    let escalated = 0;
    for (const row of rows) {
      const done = await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.payment.updateMany({
          where: { id: row.id, status: 'PENDING_VERIFICATION', escalatedAt: null },
          data: { escalatedAt: new Date() },
        });
        if (count === 0) {
          return false;
        }
        await this.events.publish(tx, 'payment.verification_overdue', {
          paymentId: row.id,
          invoiceId: row.invoice_id,
          invoiceNumber: row.number,
          amountMinor: row.amount_minor,
          payerId: row.payer_id,
          firstClassAt: row.first_class_at ? row.first_class_at.toISOString() : null,
        });
        return true;
      });
      escalated += done ? 1 : 0;
    }
    if (escalated > 0) {
      this.logger.warn({ escalated }, 'Payment verifications overdue');
    }
    return escalated;
  }

  private async requireAccount(accountId: string, activeOnly: boolean): Promise<void> {
    const account = await this.prisma.paymentAccount.findUnique({
      where: { id: accountId },
      select: { active: true },
    });
    if (!account || (activeOnly && !account.active)) {
      throw new NotFoundError('payment-account-not-found', 'The payment account does not exist.');
    }
  }

  /**
   * Finance confirms the money arrived (PRD §9): the amount received and the
   * statement reference are recorded, the ledger posts cash against deferred
   * revenue, and the invoice is paid.
   */
  async verify(
    actor: Actor,
    paymentId: string,
    body: VerifyPaymentBody,
  ): Promise<AdminPaymentDetailView> {
    const payment = await this.pendingPayment(paymentId);
    assertNotOwnPayment(actor, payment);
    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: payment.invoiceId },
    });
    const due = invoice.totalMinor - invoice.creditAppliedMinor;
    if (body.receivedAmountMinor !== due) {
      throw new InvalidInputError(
        'amount-mismatch',
        'The amount received does not match the invoice. Reject the payment or ask the payer to pay the difference.',
        { expectedMinor: due },
      );
    }
    const paymentAccountId = body.paymentAccountId ?? payment.paymentAccountId;
    if (body.paymentAccountId) {
      await this.requireAccount(body.paymentAccountId, false);
    }
    const files = await this.storage.findFiles([payment.proofFileId]);
    if (files[0]?.status !== 'CLEAN') {
      throw new InvalidStateError(
        'file-not-scanned',
        'The proof has not passed the malware scan yet.',
      );
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.movePayment(tx, paymentId, {
        status: 'APPROVED',
        receivedAmountMinor: body.receivedAmountMinor,
        statementRef: body.statementRef,
        verifiedById: actor.userId,
        verifiedAt: now,
        paymentAccountId,
      });
      await this.moveInvoice(tx, invoice, ['PENDING_VERIFICATION'], {
        status: 'PAID',
        paidAt: now,
      });
      await this.ledger.post(
        tx,
        paymentReceivedJournal({
          paymentId,
          amountMinor: body.receivedAmountMinor,
          currency: invoice.currency,
          invoiceNumber: invoice.number,
        }),
        actor.userId,
      );
      await this.events.publish(tx, 'payment.verified', {
        paymentId,
        invoiceId: invoice.id,
        payerId: payment.payerId,
        bookingId: invoice.bookingId,
        periodId: invoice.periodId,
      });
      await this.events.publish(tx, 'invoice.paid', {
        invoiceId: invoice.id,
        payerId: payment.payerId,
        bookingId: invoice.bookingId,
        periodId: invoice.periodId,
        paymentId,
      });
      await this.record(actor.userId, 'payment.verified', paymentId, tx, {
        invoiceId: invoice.id,
        receivedAmountMinor: body.receivedAmountMinor,
        statementRef: body.statementRef,
        paymentAccountId,
      });
    });
    return this.getAdmin(actor, paymentId);
  }

  /** The payer may submit again; the invoice goes back to UNPAID (or OVERDUE if past due). */
  async reject(actor: Actor, paymentId: string, reason: string): Promise<AdminPaymentDetailView> {
    const payment = await this.pendingPayment(paymentId);
    assertNotOwnPayment(actor, payment);
    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: payment.invoiceId },
    });
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.movePayment(tx, paymentId, {
        status: 'REJECTED',
        rejectionReason: reason,
        verifiedById: actor.userId,
        verifiedAt: now,
      });
      await this.moveInvoice(tx, invoice, ['PENDING_VERIFICATION'], {
        status: invoice.dueAt < now ? 'OVERDUE' : 'UNPAID',
      });
      await this.events.publish(tx, 'payment.rejected', {
        paymentId,
        invoiceId: invoice.id,
        payerId: payment.payerId,
        reason,
      });
      await this.record(actor.userId, 'payment.rejected', paymentId, tx, {
        invoiceId: invoice.id,
        reason,
      });
    });
    return this.getAdmin(actor, paymentId);
  }

  /**
   * Earlier payments whose proof file has the same SHA-256. Reads through the
   * payment's own proof-file relation; a StorageFacade lookup by checksum
   * would be the cleaner boundary.
   */
  private async paymentsWithProofHash(checksum: string): Promise<string[]> {
    const rows = await this.prisma.payment.findMany({
      where: { proofFile: { checksumSha256: checksum } },
      select: { id: true },
      take: 20,
    });
    return rows.map((row) => row.id);
  }

  private async pendingPayment(paymentId: string): Promise<Payment> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) {
      throw new NotFoundError('payment-not-found', 'The payment does not exist.');
    }
    if (payment.status !== 'PENDING_VERIFICATION') {
      throw new InvalidStateError('payment-already-decided', 'This payment was already decided.', {
        status: payment.status,
      });
    }
    return payment;
  }

  private async movePayment(
    tx: Tx,
    paymentId: string,
    data: Prisma.PaymentUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: 'PENDING_VERIFICATION' },
      data,
    });
    if (count === 0) {
      throw new ConflictError(
        'payment-changed',
        'The payment changed meanwhile. Reload and try again.',
      );
    }
  }

  private async moveInvoice(
    tx: Tx,
    invoice: Invoice,
    from: Invoice['status'][],
    data: Prisma.InvoiceUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await tx.invoice.updateMany({
      where: { id: invoice.id, status: { in: from } },
      data,
    });
    if (count === 0) {
      throw new ConflictError(
        'invoice-changed',
        'The invoice changed meanwhile. Reload and try again.',
      );
    }
  }

  private record(
    actorId: string,
    action: string,
    paymentId: string,
    tx: Tx,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId, action, entityType: 'payment', entityId: paymentId, metadata },
      tx,
    );
  }
}

function toAdminView(
  payment: PaymentWithInvoice,
  contact: { fullName: string; email: string | null; phone: string | null } | undefined,
): AdminPaymentView {
  return {
    ...toPaymentView(payment),
    payerId: payment.payerId,
    payer: {
      fullName: contact?.fullName ?? 'Unknown',
      email: contact?.email ?? null,
      phone: contact?.phone ?? null,
    },
    invoice: {
      id: payment.invoice.id,
      number: payment.invoice.number,
      totalMinor: payment.invoice.totalMinor,
      amountDueMinor: payment.invoice.totalMinor - payment.invoice.creditAppliedMinor,
      currency: payment.invoice.currency,
      status: payment.invoice.status,
    },
    proofFileId: payment.proofFileId,
    duplicateProofOf: payment.duplicateProofOf,
    receivedAmountMinor: payment.receivedAmountMinor,
    statementRef: payment.statementRef,
    verifiedById: payment.verifiedById,
  };
}

/** Message and metadata of an error, to tell the partial unique indexes apart. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return '';
  }
  const meta = (error as { meta?: unknown }).meta;
  let detail = '';
  try {
    detail = meta === undefined ? '' : JSON.stringify(meta);
  } catch {
    detail = '';
  }
  return `${error.message} ${detail}`;
}
