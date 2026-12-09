import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Payout, PayoutStatus, Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';
import { type PayoutAccountSummary, TeachersFacade } from '../../teachers/index.js';
import { payoutPaidJournal } from '../domain/journals.js';
import { nextSettlementCycleStart, settlementCycleKey } from '../domain/settlement-cycle.js';
import type {
  AdminPayoutListQuery,
  AdminPayoutView,
  FileUrlView,
  MarkPayoutPaidBody,
  PayoutBatchResult,
  PayoutListQuery,
  PayoutView,
  RequestWithdrawalBody,
} from '../finance.contracts.js';
import { LedgerWriter } from '../infrastructure/ledger.writer.js';
import { EarningsService } from './earnings.service.js';

const withCount = { _count: { select: { earnings: true } } } satisfies Prisma.PayoutInclude;
const PROOF_URL_TTL_SECONDS = 5 * 60;
/** Withdrawals that count against the one-per-cycle limit. */
const LIVE_PAYOUT_STATUSES: readonly PayoutStatus[] = ['REQUESTED', 'APPROVED', 'PAID'];
type PayoutRow = Prisma.PayoutGetPayload<{ include: typeof withCount }>;

/** Withdrawals: REQUESTED → APPROVED → PAID, or REJECTED / CANCELLED (ARCHITECTURE §5.6). */
@Injectable()
export class PayoutsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly earnings: EarningsService,
    private readonly teachers: TeachersFacade,
    private readonly settings: SettingsFacade,
    private readonly storage: StorageFacade,
    private readonly ledger: LedgerWriter,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly identity: IdentityFacade,
  ) {}

  /**
   * `POST /withdrawals`. Takes the whole available balance, which the Ustad
   * confirms by sending the amount they saw; earnings are whole rows, so a
   * partial amount could not be matched exactly. One withdrawal per
   * settlement cycle (`finance.settlementCycle`, PRD §9); requests of one
   * cycle form the batch finance approves and pays together.
   */
  async request(actor: Actor, body: RequestWithdrawalBody): Promise<PayoutView> {
    const teacherId = await this.earnings.ownTeacherId(actor);
    const account = await this.teachers.getPayoutAccount(teacherId, body.payoutAccountId);
    if (!account) {
      throw new NotFoundError('payout-account-not-found', 'Add this payout account first.');
    }
    const [minimum, cycle] = await Promise.all([
      this.settings.get('finance.minPayoutMinor'),
      this.settings.get('finance.settlementCycle'),
    ]);
    const now = new Date();
    const cycleKey = settlementCycleKey(now, cycle);
    const payout = await this.prisma.$transaction(async (tx) => {
      // One request at a time per Ustad, so the cycle check below holds.
      await tx.$queryRaw`SELECT id FROM teacher_profiles WHERE id = ${teacherId}::uuid FOR UPDATE`;
      const earlier = await tx.payout.findFirst({
        where: { teacherId, cycleKey, status: { in: [...LIVE_PAYOUT_STATUSES] } },
        select: { id: true },
      });
      if (earlier) {
        throw new InvalidStateError(
          'settlement-cycle-used',
          'You already requested a withdrawal in this settlement cycle.',
          { cycleKey, nextCycleStartsAt: nextSettlementCycleStart(now, cycle).toISOString() },
        );
      }
      const available = await tx.teacherEarning.findMany({
        where: { teacherId, status: 'AVAILABLE' },
        select: { id: true, netMinor: true, currency: true },
      });
      const balance = available.reduce((sum, earning) => sum + earning.netMinor, 0);
      if (balance <= 0) {
        throw new InvalidStateError('nothing-to-withdraw', 'You have no available balance.');
      }
      if (body.amountMinor !== balance) {
        throw new ConflictError(
          'balance-changed',
          'Your available balance changed. Review it and try again.',
          { availableMinor: balance },
        );
      }
      if (balance < minimum) {
        throw new InvalidInputError(
          'below-minimum-payout',
          'The available balance is below the minimum withdrawal.',
          { minPayoutMinor: minimum, availableMinor: balance },
        );
      }
      const created = await tx.payout.create({
        data: {
          teacherId,
          payoutAccountId: account.id,
          amountMinor: balance,
          currency: available[0]?.currency ?? 'PKR',
          cycleKey,
        },
      });
      const { count } = await tx.teacherEarning.updateMany({
        where: { id: { in: available.map((earning) => earning.id) }, status: 'AVAILABLE' },
        data: { status: 'IN_PAYOUT', payoutId: created.id },
      });
      if (count !== available.length) {
        throw new ConflictError('balance-changed', 'Your available balance changed. Try again.');
      }
      await this.events.publish(tx, 'payout.requested', {
        payoutId: created.id,
        teacherId,
        amountMinor: balance,
      });
      await this.record(actor.userId, 'payout.requested', created.id, tx, {
        amountMinor: balance,
        earnings: available.length,
      });
      return created;
    });
    return this.view(payout.id, account);
  }

  async listMine(actor: Actor, query: PayoutListQuery): Promise<Page<PayoutView>> {
    const teacherId = await this.earnings.ownTeacherId(actor);
    const rows = await this.prisma.payout.findMany({
      where: {
        teacherId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: withCount,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const accounts = new Map(
      (await this.teachers.listPayoutAccounts(teacherId)).map((account) => [account.id, account]),
    );
    return {
      items: page.items.map((row) => toPayoutView(row, accounts.get(row.payoutAccountId) ?? null)),
      nextCursor: page.nextCursor,
    };
  }

  /** The Ustad withdraws their request before finance acts on it. */
  async cancel(actor: Actor, payoutId: string): Promise<PayoutView> {
    const teacherId = await this.earnings.ownTeacherId(actor);
    const payout = await this.load(payoutId);
    if (payout.teacherId !== teacherId) {
      throw new NotFoundError('payout-not-found', 'The withdrawal does not exist.');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, payout, ['REQUESTED'], { status: 'CANCELLED' });
      await this.releaseEarnings(tx, payoutId);
      await this.record(actor.userId, 'payout.cancelled', payoutId, tx, {});
    });
    return this.view(payoutId);
  }

  async listAdmin(query: AdminPayoutListQuery): Promise<Page<AdminPayoutView>> {
    const rows = await this.prisma.payout.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.cycleKey ? { cycleKey: query.cycleKey } : {}),
        ...(query.q
          ? {
              OR: [
                { reference: { contains: query.q, mode: 'insensitive' as const } },
                { teacher: { userId: { in: await this.identity.findUserIdsMatching(query.q) } } },
              ],
            }
          : {}),
        ...(query.cursor ? { id: { gt: query.cursor } } : {}),
      },
      include: withCount,
      orderBy: { id: 'asc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: await this.adminViews(page.items), nextCursor: page.nextCursor };
  }

  async getAdmin(payoutId: string): Promise<AdminPayoutView> {
    const payout = await this.prisma.payout.findUnique({
      where: { id: payoutId },
      include: withCount,
    });
    if (!payout) {
      throw new NotFoundError('payout-not-found', 'The withdrawal does not exist.');
    }
    const [view] = await this.adminViews([payout]);
    if (!view) {
      throw new NotFoundError('payout-not-found', 'The withdrawal does not exist.');
    }
    return view;
  }

  async approve(actor: Actor, payoutId: string): Promise<AdminPayoutView> {
    const payout = await this.load(payoutId);
    await this.prisma.$transaction((tx) => this.approveIn(tx, actor, payout));
    return this.getAdmin(payoutId);
  }

  /**
   * Approves every REQUESTED withdrawal of one settlement cycle: the payout
   * batch (PRD §9). Each is approved in its own transaction; one that changed
   * meanwhile is skipped.
   */
  async approveBatch(actor: Actor, cycleKey: string): Promise<PayoutBatchResult> {
    const rows = await this.prisma.payout.findMany({
      where: { cycleKey, status: 'REQUESTED' },
      orderBy: { id: 'asc' },
      take: 500,
    });
    let approved = 0;
    for (const payout of rows) {
      try {
        await this.prisma.$transaction((tx) => this.approveIn(tx, actor, payout));
        approved += 1;
      } catch (error) {
        if (!(error instanceof ConflictError) && !(error instanceof InvalidStateError)) {
          throw error;
        }
      }
    }
    return { cycleKey, approved, skipped: rows.length - approved };
  }

  /** Staff open the payout proof (short-lived link, audited). */
  async proofUrlAdmin(actor: Actor, payoutId: string): Promise<FileUrlView> {
    const payout = await this.load(payoutId);
    return this.proofUrl(actor, payout);
  }

  /** The Ustad opens the proof of their own payout. */
  async proofUrlMine(actor: Actor, payoutId: string): Promise<FileUrlView> {
    const teacherId = await this.earnings.ownTeacherId(actor);
    const payout = await this.load(payoutId);
    if (payout.teacherId !== teacherId) {
      throw new NotFoundError('payout-not-found', 'The withdrawal does not exist.');
    }
    return this.proofUrl(actor, payout);
  }

  private async proofUrl(actor: Actor, payout: Payout): Promise<FileUrlView> {
    if (!payout.proofFileId) {
      throw new NotFoundError('payout-proof-not-found', 'No proof was attached to this payout.');
    }
    const url = await this.storage.downloadUrl(payout.proofFileId, PROOF_URL_TTL_SECONDS);
    await this.record(actor.userId, 'payout.proof_viewed', payout.id, this.prisma, {});
    return { url, expiresAt: new Date(Date.now() + PROOF_URL_TTL_SECONDS * 1000).toISOString() };
  }

  private async approveIn(tx: Tx, actor: Actor, payout: Payout): Promise<void> {
    await this.move(tx, payout, ['REQUESTED'], {
      status: 'APPROVED',
      decidedById: actor.userId,
      decidedAt: new Date(),
    });
    await this.events.publish(tx, 'payout.approved', {
      payoutId: payout.id,
      teacherId: payout.teacherId,
      amountMinor: payout.amountMinor,
    });
    await this.record(actor.userId, 'payout.approved', payout.id, tx, {});
  }

  async reject(actor: Actor, payoutId: string, reason: string): Promise<AdminPayoutView> {
    const payout = await this.load(payoutId);
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, payout, ['REQUESTED', 'APPROVED'], {
        status: 'REJECTED',
        rejectionReason: reason,
        decidedById: actor.userId,
        decidedAt: new Date(),
      });
      await this.releaseEarnings(tx, payoutId);
      await this.events.publish(tx, 'payout.rejected', {
        payoutId,
        teacherId: payout.teacherId,
        reason,
      });
      await this.record(actor.userId, 'payout.rejected', payoutId, tx, { reason });
    });
    return this.getAdmin(payoutId);
  }

  /** Finance sent the money: the ledger settles the Ustad payable against cash. */
  async markPaid(
    actor: Actor,
    payoutId: string,
    body: MarkPayoutPaidBody,
  ): Promise<AdminPayoutView> {
    const payout = await this.load(payoutId);
    if (body.proofFileId) {
      await this.storage.requireAttachable(body.proofFileId, actor.userId, 'PAYMENT_PROOF');
    }
    if (body.paidFromAccountId) {
      const account = await this.prisma.paymentAccount.findUnique({
        where: { id: body.paidFromAccountId },
        select: { id: true },
      });
      if (!account) {
        throw new NotFoundError('payment-account-not-found', 'The payment account does not exist.');
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, payout, ['APPROVED'], {
        status: 'PAID',
        paidById: actor.userId,
        paidAt: new Date(),
        reference: body.reference,
        proofFileId: body.proofFileId ?? null,
        paidFromAccountId: body.paidFromAccountId ?? null,
      });
      await tx.teacherEarning.updateMany({
        where: { payoutId, status: 'IN_PAYOUT' },
        data: { status: 'PAID' },
      });
      await this.ledger.post(
        tx,
        payoutPaidJournal({
          payoutId,
          teacherId: payout.teacherId,
          amountMinor: payout.amountMinor,
          currency: payout.currency,
        }),
        actor.userId,
      );
      await this.events.publish(tx, 'payout.paid', {
        payoutId,
        teacherId: payout.teacherId,
        amountMinor: payout.amountMinor,
      });
      await this.record(actor.userId, 'payout.paid', payoutId, tx, { reference: body.reference });
    });
    return this.getAdmin(payoutId);
  }

  private async load(payoutId: string): Promise<Payout> {
    const payout = await this.prisma.payout.findUnique({ where: { id: payoutId } });
    if (!payout) {
      throw new NotFoundError('payout-not-found', 'The withdrawal does not exist.');
    }
    return payout;
  }

  private async move(
    tx: Tx,
    payout: Payout,
    from: PayoutStatus[],
    data: Prisma.PayoutUncheckedUpdateManyInput,
  ): Promise<void> {
    if (!from.includes(payout.status)) {
      throw new InvalidStateError(
        'payout-wrong-status',
        'This withdrawal cannot change that way.',
        {
          status: payout.status,
        },
      );
    }
    const { count } = await tx.payout.updateMany({
      where: { id: payout.id, status: { in: from } },
      data,
    });
    if (count === 0) {
      throw new ConflictError(
        'payout-changed',
        'The withdrawal changed meanwhile. Reload and try again.',
      );
    }
  }

  private async releaseEarnings(tx: Tx, payoutId: string): Promise<void> {
    await tx.teacherEarning.updateMany({
      where: { payoutId, status: 'IN_PAYOUT' },
      data: { status: 'AVAILABLE', payoutId: null },
    });
  }

  private async view(payoutId: string, account?: PayoutAccountSummary): Promise<PayoutView> {
    const payout = await this.prisma.payout.findUniqueOrThrow({
      where: { id: payoutId },
      include: withCount,
    });
    const resolved =
      account ?? (await this.teachers.getPayoutAccount(payout.teacherId, payout.payoutAccountId));
    return toPayoutView(payout, resolved);
  }

  private async adminViews(rows: readonly PayoutRow[]): Promise<AdminPayoutView[]> {
    const teachers = await this.teachers.findSummaries(rows.map((row) => row.teacherId));
    return Promise.all(
      rows.map(async (row) => {
        const account = await this.teachers.getPayoutAccount(row.teacherId, row.payoutAccountId);
        const teacher = teachers.get(row.teacherId);
        return {
          ...toPayoutView(row, account),
          teacher: teacher ? { id: teacher.id, displayName: teacher.displayName } : null,
        };
      }),
    );
  }

  private record(
    actorId: string,
    action: string,
    payoutId: string,
    tx: Tx,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId, action, entityType: 'payout', entityId: payoutId, metadata },
      tx,
    );
  }
}

function toPayoutView(payout: PayoutRow, account: PayoutAccountSummary | null): PayoutView {
  return {
    id: payout.id,
    teacherId: payout.teacherId,
    amountMinor: payout.amountMinor,
    currency: payout.currency,
    status: payout.status,
    earningsCount: payout._count.earnings,
    payoutAccount: account
      ? {
          id: account.id,
          method: account.method,
          accountTitle: account.accountTitle,
          accountLast4: account.accountLast4,
          bankName: account.bankName,
        }
      : null,
    rejectionReason: payout.rejectionReason,
    decidedAt: payout.decidedAt ? payout.decidedAt.toISOString() : null,
    paidAt: payout.paidAt ? payout.paidAt.toISOString() : null,
    reference: payout.reference,
    hasProof: payout.proofFileId !== null,
    cycleKey: payout.cycleKey,
    paidFromAccountId: payout.paidFromAccountId,
    createdAt: payout.createdAt.toISOString(),
  };
}
