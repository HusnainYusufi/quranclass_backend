import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { LedgerAdjustment, Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import {
  type AdjustmentDraft,
  adjustmentJournal,
  debitTotal,
  type JournalLine,
} from '../domain/journals.js';
import type {
  AdjustmentListQuery,
  AdjustmentView,
  CreateAdjustmentBody,
} from '../finance.contracts.js';
import { LedgerWriter } from '../infrastructure/ledger.writer.js';
import { CreditsService } from './credits.service.js';

const CURRENCY = 'PKR';

/**
 * Ledger adjustments with maker-checker approval (PRD §9 financial controls,
 * AC-26). A request posts nothing; a different staff member approves it,
 * which posts the ADJUSTMENT journal and its effect: an Ustad balance row
 * (clawback or credit) that settles through payouts, or a payer's goodwill
 * class credit. Corrections move money between platform accounts only.
 */
@Injectable()
export class AdjustmentsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerWriter,
    private readonly credits: CreditsService,
    private readonly teachers: TeachersFacade,
    private readonly identity: IdentityFacade,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
  ) {}

  async request(actor: Actor, body: CreateAdjustmentBody): Promise<AdjustmentView> {
    let data: Prisma.LedgerAdjustmentUncheckedCreateInput;
    switch (body.kind) {
      case 'TEACHER_CLAWBACK':
      case 'TEACHER_CREDIT': {
        const teacher = await this.teachers.findSummary(body.teacherId);
        if (!teacher) {
          throw new NotFoundError('teacher-not-found', 'The Ustad does not exist.');
        }
        data = {
          kind: body.kind,
          teacherId: body.teacherId,
          amountMinor: body.amountMinor,
          reason: body.reason,
          requestedById: actor.userId,
        };
        break;
      }
      case 'PAYER_CREDIT': {
        const contacts = await this.identity.findContacts([body.payerId]);
        if (!contacts.has(body.payerId)) {
          throw new NotFoundError('user-not-found', 'The payer does not exist.');
        }
        data = {
          kind: body.kind,
          payerId: body.payerId,
          amountMinor: body.amountMinor,
          reason: body.reason,
          requestedById: actor.userId,
        };
        break;
      }
      case 'CORRECTION': {
        // Validates accounts and balance exactly as approval will post it.
        adjustmentJournal({
          adjustmentId: '00000000-0000-0000-0000-000000000000',
          currency: CURRENCY,
          memo: body.reason,
          draft: { kind: 'CORRECTION', lines: body.lines },
        });
        data = {
          kind: body.kind,
          lines: body.lines as unknown as Prisma.InputJsonValue,
          amountMinor: debitTotal(body.lines),
          reason: body.reason,
          requestedById: actor.userId,
        };
        break;
      }
    }
    const adjustment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.ledgerAdjustment.create({ data: { ...data, currency: CURRENCY } });
      await this.events.publish(tx, 'adjustment.requested', {
        adjustmentId: created.id,
        kind: created.kind,
        amountMinor: created.amountMinor,
        requestedById: actor.userId,
      });
      await this.record(actor.userId, 'adjustment.requested', created.id, tx, {
        kind: created.kind,
        amountMinor: created.amountMinor,
        teacherId: created.teacherId,
        payerId: created.payerId,
      });
      return created;
    });
    return this.get(adjustment.id);
  }

  async list(query: AdjustmentListQuery): Promise<Page<AdjustmentView>> {
    const rows = await this.prisma.ledgerAdjustment.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.payerId ? { payerId: query.payerId } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: await this.views(page.items), nextCursor: page.nextCursor };
  }

  async get(adjustmentId: string): Promise<AdjustmentView> {
    const row = await this.prisma.ledgerAdjustment.findUnique({ where: { id: adjustmentId } });
    if (!row) {
      throw new NotFoundError('adjustment-not-found', 'The adjustment does not exist.');
    }
    const [view] = await this.views([row]);
    if (!view) {
      throw new NotFoundError('adjustment-not-found', 'The adjustment does not exist.');
    }
    return view;
  }

  /** A second staff member approves: the journal and its effect are posted together. */
  async approve(actor: Actor, adjustmentId: string, note?: string): Promise<AdjustmentView> {
    await this.prisma.$transaction(async (tx) => {
      const adjustment = await this.lockRequested(tx, adjustmentId);
      if (adjustment.requestedById === actor.userId) {
        throw new ForbiddenError(
          'adjustment-self-approval',
          'Another staff member must approve an adjustment you requested.',
        );
      }
      const journalId = await this.ledger.post(
        tx,
        adjustmentJournal({
          adjustmentId: adjustment.id,
          currency: adjustment.currency,
          memo: `Adjustment: ${adjustment.reason}`,
          draft: toDraft(adjustment),
        }),
        actor.userId,
      );
      if (!journalId) {
        throw new ConflictError('adjustment-changed', 'This adjustment was already posted.');
      }
      const now = new Date();
      const { count } = await tx.ledgerAdjustment.updateMany({
        where: { id: adjustment.id, status: 'REQUESTED' },
        data: {
          status: 'APPROVED',
          decidedById: actor.userId,
          decidedAt: now,
          decisionNote: note ?? null,
          journalId,
        },
      });
      if (count === 0) {
        throw new ConflictError('adjustment-changed', 'The adjustment changed meanwhile.');
      }
      if (adjustment.kind === 'TEACHER_CLAWBACK' || adjustment.kind === 'TEACHER_CREDIT') {
        const net =
          adjustment.kind === 'TEACHER_CLAWBACK' ? -adjustment.amountMinor : adjustment.amountMinor;
        // Settles through the same payouts as session earnings: a clawback
        // lowers the next withdrawal, a credit raises it.
        await tx.teacherEarning.create({
          data: {
            teacherId: adjustment.teacherId ?? '',
            kind: 'ADJUSTMENT',
            adjustmentId: adjustment.id,
            grossMinor: net,
            commissionBasisPoints: 0,
            commissionMinor: 0,
            netMinor: net,
            currency: adjustment.currency,
            status: 'AVAILABLE',
            availableAt: now,
          },
        });
      }
      if (adjustment.kind === 'PAYER_CREDIT' && adjustment.payerId) {
        await this.credits.issue(tx, {
          payerId: adjustment.payerId,
          amountMinor: adjustment.amountMinor,
          kind: 'GOODWILL',
          referenceKey: `adjustment/${adjustment.id}`,
          invoiceId: null,
          adjustmentId: adjustment.id,
          note: adjustment.reason,
          createdById: actor.userId,
        });
      }
      await this.events.publish(tx, 'adjustment.decided', {
        adjustmentId: adjustment.id,
        kind: adjustment.kind,
        approved: true,
        teacherId: adjustment.teacherId,
        payerId: adjustment.payerId,
        amountMinor: adjustment.amountMinor,
        requestedById: adjustment.requestedById,
      });
      await this.record(actor.userId, 'adjustment.approved', adjustment.id, tx, {
        journalId,
        note: note ?? null,
      });
    });
    return this.get(adjustmentId);
  }

  /** Another staff member turns the request down; nothing is posted. */
  async reject(actor: Actor, adjustmentId: string, reason: string): Promise<AdjustmentView> {
    await this.prisma.$transaction(async (tx) => {
      const adjustment = await this.lockRequested(tx, adjustmentId);
      if (adjustment.requestedById === actor.userId) {
        throw new ForbiddenError(
          'adjustment-self-approval',
          'Cancel your own request instead of rejecting it.',
        );
      }
      await tx.ledgerAdjustment.update({
        where: { id: adjustment.id },
        data: {
          status: 'REJECTED',
          decidedById: actor.userId,
          decidedAt: new Date(),
          decisionNote: reason,
        },
      });
      await this.events.publish(tx, 'adjustment.decided', {
        adjustmentId: adjustment.id,
        kind: adjustment.kind,
        approved: false,
        teacherId: adjustment.teacherId,
        payerId: adjustment.payerId,
        amountMinor: adjustment.amountMinor,
        requestedById: adjustment.requestedById,
      });
      await this.record(actor.userId, 'adjustment.rejected', adjustment.id, tx, { reason });
    });
    return this.get(adjustmentId);
  }

  /** The requester withdraws their own request. */
  async cancel(actor: Actor, adjustmentId: string): Promise<AdjustmentView> {
    await this.prisma.$transaction(async (tx) => {
      const adjustment = await this.lockRequested(tx, adjustmentId);
      if (adjustment.requestedById !== actor.userId) {
        throw new ForbiddenError(
          'adjustment-not-yours',
          'Only the staff member who requested it can cancel it.',
        );
      }
      await tx.ledgerAdjustment.update({
        where: { id: adjustment.id },
        data: { status: 'CANCELLED', decidedAt: new Date() },
      });
      await this.record(actor.userId, 'adjustment.cancelled', adjustment.id, tx, {});
    });
    return this.get(adjustmentId);
  }

  private async lockRequested(tx: Tx, adjustmentId: string): Promise<LedgerAdjustment> {
    await tx.$queryRaw`SELECT id FROM ledger_adjustments WHERE id = ${adjustmentId}::uuid FOR UPDATE`;
    const adjustment = await tx.ledgerAdjustment.findUnique({ where: { id: adjustmentId } });
    if (!adjustment) {
      throw new NotFoundError('adjustment-not-found', 'The adjustment does not exist.');
    }
    if (adjustment.status !== 'REQUESTED') {
      throw new InvalidStateError(
        'adjustment-not-pending',
        'This adjustment was already decided.',
        { status: adjustment.status },
      );
    }
    return adjustment;
  }

  private async views(rows: readonly LedgerAdjustment[]): Promise<AdjustmentView[]> {
    const teacherIds = rows.map((row) => row.teacherId).filter((id): id is string => !!id);
    const userIds = rows.flatMap((row) =>
      [row.payerId, row.requestedById, row.decidedById].filter((id): id is string => !!id),
    );
    const [teachers, contacts] = await Promise.all([
      teacherIds.length ? this.teachers.findSummaries(teacherIds) : new Map(),
      userIds.length ? this.identity.findContacts([...new Set(userIds)]) : new Map(),
    ]);
    const name = (id: string | null): string | null =>
      id ? ((contacts.get(id) as { fullName: string } | undefined)?.fullName ?? null) : null;
    return rows.map((row) => {
      const teacher = row.teacherId
        ? (teachers.get(row.teacherId) as { id: string; displayName: string } | undefined)
        : undefined;
      return {
        id: row.id,
        kind: row.kind,
        status: row.status,
        teacher: teacher ? { id: teacher.id, displayName: teacher.displayName } : null,
        payer: row.payerId ? { id: row.payerId, fullName: name(row.payerId) ?? 'Unknown' } : null,
        amountMinor: row.amountMinor,
        currency: row.currency,
        lines: Array.isArray(row.lines) ? (row.lines as unknown as JournalLine[]) : null,
        reason: row.reason,
        requestedById: row.requestedById,
        requestedByName: name(row.requestedById),
        decidedById: row.decidedById,
        decidedByName: name(row.decidedById),
        decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
        decisionNote: row.decisionNote,
        journalId: row.journalId,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  private record(
    actorId: string,
    action: string,
    adjustmentId: string,
    tx: Tx,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId, action, entityType: 'ledger_adjustment', entityId: adjustmentId, metadata },
      tx,
    );
  }
}

function toDraft(adjustment: LedgerAdjustment): AdjustmentDraft {
  switch (adjustment.kind) {
    case 'TEACHER_CLAWBACK':
    case 'TEACHER_CREDIT':
      return {
        kind: adjustment.kind,
        teacherId: adjustment.teacherId ?? '',
        amountMinor: adjustment.amountMinor,
      };
    case 'PAYER_CREDIT':
      return { kind: 'PAYER_CREDIT', amountMinor: adjustment.amountMinor };
    case 'CORRECTION':
      return {
        kind: 'CORRECTION',
        lines: (adjustment.lines as unknown as JournalLine[]) ?? [],
      };
  }
}
