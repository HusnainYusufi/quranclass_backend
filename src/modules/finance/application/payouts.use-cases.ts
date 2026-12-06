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
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';
import { type PayoutAccountSummary, TeachersFacade } from '../../teachers/index.js';
import { payoutPaidJournal } from '../domain/journals.js';
import type {
  AdminPayoutListQuery,
  AdminPayoutView,
  MarkPayoutPaidBody,
  PayoutListQuery,
  PayoutView,
  RequestWithdrawalBody,
} from '../finance.contracts.js';
import { LedgerWriter } from '../infrastructure/ledger.writer.js';
import { EarningsService } from './earnings.service.js';

const withCount = { _count: { select: { earnings: true } } } satisfies Prisma.PayoutInclude;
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
  ) {}

  /**
   * `POST /withdrawals`. Takes the whole available balance, which the Ustad
   * confirms by sending the amount they saw; earnings are whole rows, so a
   * partial amount could not be matched exactly.
   */
  async request(actor: Actor, body: RequestWithdrawalBody): Promise<PayoutView> {
    const teacherId = await this.earnings.ownTeacherId(actor);
    const account = await this.teachers.getPayoutAccount(teacherId, body.payoutAccountId);
    if (!account) {
      throw new NotFoundError('payout-account-not-found', 'Add this payout account first.');
    }
    const minimum = await this.settings.get('finance.minPayoutMinor');
    const payout = await this.prisma.$transaction(async (tx) => {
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
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, payout, ['REQUESTED'], {
        status: 'APPROVED',
        decidedById: actor.userId,
        decidedAt: new Date(),
      });
      await this.record(actor.userId, 'payout.approved', payoutId, tx, {});
    });
    return this.getAdmin(payoutId);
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
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, payout, ['APPROVED'], {
        status: 'PAID',
        paidById: actor.userId,
        paidAt: new Date(),
        reference: body.reference,
        proofFileId: body.proofFileId ?? null,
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
    createdAt: payout.createdAt.toISOString(),
  };
}
