import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { ConflictError, NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma, RateProposal, TeacherProfile } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { isUniqueViolation, postgresCodes } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import {
  assertCanPropose,
  assertRateChange,
  planProposalDecision,
  type Rates,
} from '../domain/rate-proposal.js';
import { RateProposalRepository } from '../infrastructure/rate-proposal.repository.js';
import { TeacherRepository } from '../infrastructure/teacher.repository.js';
import type {
  AdminRateProposalListQuery,
  AdminRateProposalView,
  ApproveRateProposalBody,
  ProposeRatesBody,
  RateProposalListQuery,
  RateProposalView,
} from '../teachers.contracts.js';
import { toAdminRateProposalView, toRateProposalView } from './views.js';

const pendingExists = (proposalId?: string) =>
  new ConflictError(
    'rate-proposal-pending',
    'You already have a rate proposal waiting for review. Withdraw it to send a new one.',
    proposalId ? { proposalId } : undefined,
  );

const proposalNotFound = () =>
  new NotFoundError('rate-proposal-not-found', 'The rate proposal does not exist.');

const proposalChanged = () =>
  new ConflictError('rate-proposal-changed', 'The proposal changed meanwhile. Reload it.');

/**
 * Rate changes after approval (PRD §6, §9, §17, §40): the Ustad proposes the
 * full new rates, staff approve or reject, and approved rates apply to new
 * bookings only. Bookings keep the price they were quoted.
 */
@Injectable()
export class RateProposalUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly proposals: RateProposalRepository,
    private readonly teachers: TeacherRepository,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  /** `POST /me/teacher-profile/rate-proposals`. One pending proposal at a time. */
  async propose(actor: Actor, body: ProposeRatesBody): Promise<RateProposalView> {
    const teacher = await this.ownProfile(actor);
    assertCanPropose(teacher.status);
    const proposed: Rates = {
      hourlyRateMinor: body.hourlyRateMinor ?? null,
      monthlyRateMinor: body.monthlyRateMinor ?? null,
    };
    assertRateChange(teacher, proposed);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const pending = await this.proposals.findPending(teacher.id, tx);
        if (pending) {
          throw pendingExists(pending.id);
        }
        const proposal = await tx.rateProposal.create({
          data: {
            teacherId: teacher.id,
            ...proposed,
            currency: teacher.currency,
            note: body.note ?? null,
          },
        });
        await this.record(actor, 'teacher.rates_proposed', teacher.id, tx, {
          proposalId: proposal.id,
          current: ratesOf(teacher),
          proposed: { ...proposed },
        });
        await this.events.publish(tx, 'teacher.rate_proposed', {
          proposalId: proposal.id,
          teacherId: teacher.id,
          userId: teacher.userId,
        });
        return proposal;
      });
      return toRateProposalView(created);
    } catch (error) {
      // Two proposals sent at once: the partial unique index keeps one.
      if (isUniqueViolation(error) || postgresCodes(error).includes('23505')) {
        throw pendingExists();
      }
      throw error;
    }
  }

  async listOwn(actor: Actor, query: RateProposalListQuery): Promise<Page<RateProposalView>> {
    const teacher = await this.ownProfile(actor);
    const rows = await this.proposals.list(
      { teacherId: teacher.id, ...(query.status ? { status: query.status } : {}) },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toRateProposalView), nextCursor: page.nextCursor };
  }

  /** `POST /me/teacher-profile/rate-proposals/:id/withdraw`. */
  async withdraw(actor: Actor, id: string): Promise<RateProposalView> {
    const teacher = await this.ownProfile(actor);
    const proposal = await this.proposals.findById(id);
    if (!proposal || proposal.teacherId !== teacher.id) {
      throw proposalNotFound();
    }
    const to = planProposalDecision(proposal.status, 'withdraw');
    await this.prisma.$transaction(async (tx) => {
      const decided = await this.proposals.decideIfPending(
        id,
        { status: to, decidedById: actor.userId, decidedAt: new Date(), decisionNote: null },
        tx,
      );
      if (!decided) {
        throw proposalChanged();
      }
      await this.record(actor, 'teacher.rates_withdrawn', teacher.id, tx, { proposalId: id });
    });
    return toRateProposalView(await this.mustFind(id));
  }

  async listForStaff(query: AdminRateProposalListQuery): Promise<Page<AdminRateProposalView>> {
    const rows = await this.proposals.list(
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
      },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toAdminRateProposalView), nextCursor: page.nextCursor };
  }

  async getForStaff(id: string): Promise<AdminRateProposalView> {
    const proposal = await this.proposals.findWithTeacher(id);
    if (!proposal) {
      throw proposalNotFound();
    }
    return toAdminRateProposalView(proposal);
  }

  /** `POST /admin/rate-proposals/:id/approve`: the rates apply to new bookings at once. */
  async approve(
    actor: Actor,
    id: string,
    body: ApproveRateProposalBody,
  ): Promise<AdminRateProposalView> {
    const proposal = await this.mustFind(id);
    const to = planProposalDecision(proposal.status, 'approve');
    const note = body.note ?? null;
    await this.prisma.$transaction(async (tx) => {
      const decided = await this.proposals.decideIfPending(
        id,
        { status: to, decidedById: actor.userId, decidedAt: new Date(), decisionNote: note },
        tx,
      );
      if (!decided) {
        throw proposalChanged();
      }
      const teacher = await this.teachers.findById(proposal.teacherId, tx);
      if (!teacher) {
        throw proposalNotFound();
      }
      const rates = ratesOf(proposal);
      await this.teachers.setRates(teacher.id, rates, tx);
      await this.record(actor, 'teacher.rates_approved', teacher.id, tx, {
        proposalId: id,
        previous: ratesOf(teacher),
        approved: { ...rates },
      });
      await this.events.publish(tx, 'teacher.rate_decided', {
        proposalId: id,
        teacherId: teacher.id,
        userId: teacher.userId,
        approved: true,
        ...rates,
        currency: proposal.currency,
        note,
      });
    });
    return this.getForStaff(id);
  }

  /** `POST /admin/rate-proposals/:id/reject`: the current rates stay. */
  async reject(actor: Actor, id: string, reason: string): Promise<AdminRateProposalView> {
    const proposal = await this.mustFind(id);
    const to = planProposalDecision(proposal.status, 'reject');
    await this.prisma.$transaction(async (tx) => {
      const decided = await this.proposals.decideIfPending(
        id,
        { status: to, decidedById: actor.userId, decidedAt: new Date(), decisionNote: reason },
        tx,
      );
      if (!decided) {
        throw proposalChanged();
      }
      const teacher = await this.teachers.findById(proposal.teacherId, tx);
      if (!teacher) {
        throw proposalNotFound();
      }
      await this.record(actor, 'teacher.rates_rejected', teacher.id, tx, {
        proposalId: id,
        reason,
      });
      await this.events.publish(tx, 'teacher.rate_decided', {
        proposalId: id,
        teacherId: teacher.id,
        userId: teacher.userId,
        approved: false,
        ...ratesOf(proposal),
        currency: proposal.currency,
        note: reason,
      });
    });
    return this.getForStaff(id);
  }

  private async ownProfile(actor: Actor): Promise<TeacherProfile> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    return teacher;
  }

  private async mustFind(id: string): Promise<RateProposal> {
    const proposal = await this.proposals.findById(id);
    if (!proposal) {
      throw proposalNotFound();
    }
    return proposal;
  }

  private record(
    actor: Actor,
    action: string,
    teacherId: string,
    tx: Tx,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'teacher', entityId: teacherId, metadata },
      tx,
    );
  }
}

function ratesOf(source: Rates): {
  hourlyRateMinor: number | null;
  monthlyRateMinor: number | null;
} {
  return { hourlyRateMinor: source.hourlyRateMinor, monthlyRateMinor: source.monthlyRateMinor };
}
