import { Injectable, Logger } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError, NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { splitEarning } from '../domain/commission.js';
import { reversalJournal, sessionEarnedJournal } from '../domain/journals.js';
import { assertMinor } from '../domain/money.js';
import { nextSettlementCycleStart, settlementCycleKey } from '../domain/settlement-cycle.js';
import type { NewEarning } from '../finance.facade.js';
import type { EarningListQuery, EarningsSummary, EarningView } from '../finance.contracts.js';
import { LedgerWriter } from '../infrastructure/ledger.writer.js';
import { CommissionService } from './commission.service.js';
import { toEarningView } from './views.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Ustad earnings per delivered session (ARCHITECTURE §5.6). */
@Injectable()
export class EarningsService {
  private readonly logger = new Logger(EarningsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly commission: CommissionService,
    private readonly settings: SettingsFacade,
    private readonly teachers: TeachersFacade,
    private readonly ledger: LedgerWriter,
    private readonly audit: AuditFacade,
  ) {}

  /** Idempotent per session: a second call for the same session does nothing. */
  async record(tx: Tx, input: NewEarning): Promise<void> {
    assertMinor(input.grossMinor);
    assertMinor(input.paidMinor);
    const existing = await tx.teacherEarning.findUnique({ where: { sessionId: input.sessionId } });
    if (existing) {
      return;
    }
    const [rate, holdDays] = await Promise.all([
      this.commission.resolve(input.teacherId, input.packageId, tx),
      this.settings.get('finance.settlementHoldDays'),
    ]);
    const split = splitEarning(input.grossMinor, rate.basisPoints);
    await tx.teacherEarning.create({
      data: {
        teacherId: input.teacherId,
        sessionId: input.sessionId,
        bookingId: input.bookingId,
        grossMinor: split.grossMinor,
        commissionBasisPoints: rate.basisPoints,
        commissionMinor: split.commissionMinor,
        netMinor: split.netMinor,
        currency: input.currency,
        availableAt: new Date(Date.now() + holdDays * DAY_MS),
      },
    });
    await this.ledger.post(
      tx,
      sessionEarnedJournal({
        sessionId: input.sessionId,
        teacherId: input.teacherId,
        paidMinor: input.paidMinor,
        netMinor: split.netMinor,
        currency: input.currency,
      }),
      null,
    );
  }

  /** Reverses an earning not yet withdrawn. A missing or already reversed earning is a no-op. */
  async reverse(tx: Tx, sessionId: string, reason: string): Promise<void> {
    const earning = await tx.teacherEarning.findUnique({ where: { sessionId } });
    if (!earning || earning.status === 'REVERSED') {
      return;
    }
    if (earning.status === 'IN_PAYOUT' || earning.status === 'PAID') {
      throw new InvalidStateError(
        'earning-already-paid',
        'This earning is in a payout or already paid; settle it with an adjustment.',
        { status: earning.status },
      );
    }
    const { count } = await tx.teacherEarning.updateMany({
      where: { id: earning.id, status: earning.status },
      data: { status: 'REVERSED' },
    });
    if (count === 0) {
      throw new InvalidStateError('earning-changed', 'The earning changed meanwhile.');
    }
    const original = await tx.ledgerJournal.findUnique({
      where: {
        kind_referenceType_referenceId: {
          kind: 'SESSION_EARNED',
          referenceType: 'session',
          referenceId: sessionId,
        },
      },
      include: { entries: true },
    });
    if (original) {
      await this.ledger.post(
        tx,
        reversalJournal({
          kind: 'EARNING_REVERSED',
          referenceType: 'earning',
          referenceId: earning.id,
          memo: `Reversed: ${reason}`.slice(0, 500),
          currency: earning.currency,
          original: original.entries,
        }),
        null,
      );
    }
    await this.audit.record(
      {
        actorId: null,
        action: 'earning.reversed',
        entityType: 'teacher_earning',
        entityId: earning.id,
        metadata: { sessionId, reason },
      },
      tx,
    );
  }

  /** Job: earnings past the settlement hold become withdrawable. */
  async releaseDue(): Promise<number> {
    const { count } = await this.prisma.teacherEarning.updateMany({
      where: { status: 'PENDING', availableAt: { lte: new Date() } },
      data: { status: 'AVAILABLE' },
    });
    if (count > 0) {
      this.logger.log({ count }, 'Released earnings');
    }
    return count;
  }

  async summary(actor: Actor): Promise<EarningsSummary> {
    const teacherId = await this.ownTeacherId(actor);
    const now = new Date();
    const [groups, minPayoutMinor, next, cycle] = await Promise.all([
      this.prisma.teacherEarning.groupBy({
        by: ['status'],
        where: { teacherId },
        _sum: { netMinor: true },
      }),
      this.settings.get('finance.minPayoutMinor'),
      this.prisma.teacherEarning.findFirst({
        where: { teacherId, status: 'PENDING' },
        orderBy: { availableAt: 'asc' },
        select: { availableAt: true },
      }),
      this.settings.get('finance.settlementCycle'),
    ]);
    const currentCycleKey = settlementCycleKey(now, cycle);
    const thisCycle = await this.prisma.payout.findFirst({
      where: {
        teacherId,
        cycleKey: currentCycleKey,
        status: { in: ['REQUESTED', 'APPROVED', 'PAID'] },
      },
      select: { id: true },
    });
    const sum = (status: string) =>
      groups.find((group) => group.status === status)?._sum.netMinor ?? 0;
    return {
      currency: 'PKR',
      pendingMinor: sum('PENDING') + sum('ON_HOLD'),
      availableMinor: sum('AVAILABLE'),
      inPayoutMinor: sum('IN_PAYOUT'),
      paidMinor: sum('PAID'),
      minPayoutMinor,
      nextAvailableAt: next ? next.availableAt.toISOString() : null,
      settlementCycle: cycle,
      currentCycleKey,
      nextCycleStartsAt: nextSettlementCycleStart(now, cycle).toISOString(),
      withdrawalThisCycle: thisCycle !== null,
    };
  }

  async list(actor: Actor, query: EarningListQuery): Promise<Page<EarningView>> {
    const teacherId = await this.ownTeacherId(actor);
    const rows = await this.prisma.teacherEarning.findMany({
      where: {
        teacherId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toEarningView), nextCursor: page.nextCursor };
  }

  async ownTeacherId(actor: Actor): Promise<string> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    return teacher.id;
  }
}
