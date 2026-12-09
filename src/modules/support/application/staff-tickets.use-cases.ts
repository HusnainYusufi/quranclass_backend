import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Permission } from '../../../common/auth/permissions.js';
import {
  DomainError,
  InvalidInputError,
  InvalidStateError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade } from '../../identity/index.js';
import { StorageFacade } from '../../storage/index.js';
import { isSafeguarding, resolvedAtFor, statusAfterStaffMessage } from '../domain/ticket-rules.js';
import { TicketRepository } from '../infrastructure/ticket.repository.js';
import {
  COMPLAINT_CATEGORIES,
  type BulkTicketsBody,
  type BulkTicketsResultView,
  type ComplaintOutcomeBody,
  type StaffMessageBody,
  type StaffTicketDetailView,
  type StaffTicketsQuery,
  type StaffTicketSummaryView,
  type UpdateTicketBody,
} from '../support.contracts.js';
import { TicketsService } from './tickets.service.js';
import { toTicketDetail, toTicketSummary } from './views.js';

/** Staff side of support (PRD §22). Child-safety tickets need support.safeguarding. */
@Injectable()
export class StaffTicketsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tickets: TicketRepository,
    private readonly service: TicketsService,
    private readonly storage: StorageFacade,
    private readonly identity: IdentityFacade,
    private readonly events: EventBus,
  ) {}

  async list(actor: Actor, query: StaffTicketsQuery): Promise<Page<StaffTicketSummaryView>> {
    const canSeeSafeguarding = actor.permissions.has(Permission.SupportSafeguarding);
    if (query.category === 'CHILD_SAFETY' && !canSeeSafeguarding) {
      return { items: [], nextCursor: null };
    }
    const where: Prisma.TicketWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.category
        ? { category: query.category }
        : canSeeSafeguarding
          ? {}
          : { category: { not: 'CHILD_SAFETY' } }),
      ...(query.assignee === 'me'
        ? { assigneeId: actor.userId }
        : query.assignee === 'none'
          ? { assigneeId: null }
          : query.assignee
            ? { assigneeId: query.assignee }
            : {}),
      ...(query.q
        ? {
            OR: [
              { number: { contains: query.q, mode: 'insensitive' } },
              { subject: { contains: query.q, mode: 'insensitive' } },
              { requesterId: { in: await this.identity.findUserIdsMatching(query.q) } },
            ],
          }
        : {}),
    };
    const rows = await this.tickets.list(where, query.cursor, query.limit);
    const page = toPage(rows, query.limit);
    const contacts = await this.identity.findContacts([
      ...new Set(
        page.items.flatMap((ticket) =>
          ticket.assigneeId ? [ticket.requesterId, ticket.assigneeId] : [ticket.requesterId],
        ),
      ),
    ]);
    const nameOf = (userId: string | null) =>
      userId ? (contacts.get(userId)?.fullName ?? null) : null;
    return {
      items: page.items.map((ticket) => ({
        ...toTicketSummary(ticket),
        requesterId: ticket.requesterId,
        requesterName: nameOf(ticket.requesterId),
        assigneeName: nameOf(ticket.assigneeId),
      })),
      nextCursor: page.nextCursor,
    };
  }

  async get(actor: Actor, ticketId: string): Promise<StaffTicketDetailView> {
    const ticket = await this.service.loadForStaff(actor, ticketId);
    if (isSafeguarding(ticket.category)) {
      // Every staff look at a child-safety report is on record.
      await this.service.record(actor, 'ticket.viewed', ticketId, this.prisma);
    }
    return this.detail(ticketId);
  }

  async message(
    actor: Actor,
    ticketId: string,
    body: StaffMessageBody,
  ): Promise<StaffTicketDetailView> {
    const ticket = await this.service.loadForStaff(actor, ticketId);
    await this.service.requireAttachments(actor.userId, body.attachmentIds);
    await this.prisma.$transaction(async (tx) => {
      await this.tickets.addMessage(
        {
          ticketId,
          authorId: actor.userId,
          body: body.body,
          internal: body.internal,
          attachmentIds: [...new Set(body.attachmentIds)],
        },
        tx,
      );
      const status = statusAfterStaffMessage(ticket.status, body.internal);
      await this.tickets.update(
        ticketId,
        {
          status,
          resolvedAt: resolvedAtFor(status, ticket.resolvedAt, new Date()),
          // The first staff member to answer takes the ticket.
          ...(ticket.assigneeId === null && !body.internal ? { assigneeId: actor.userId } : {}),
        },
        tx,
      );
      if (!body.internal) {
        await this.events.publish(tx, 'ticket.replied', {
          ticketId,
          requesterId: ticket.requesterId,
          byStaff: true,
        });
      }
      if (isSafeguarding(ticket.category)) {
        await this.service.record(actor, 'ticket.message_added', ticketId, tx, {
          internal: body.internal,
        });
      }
    });
    return this.detail(ticketId);
  }

  async update(
    actor: Actor,
    ticketId: string,
    body: UpdateTicketBody,
  ): Promise<StaffTicketDetailView> {
    const ticket = await this.service.loadForStaff(actor, ticketId);
    if (body.assigneeId) {
      await this.requireAssignable(body.assigneeId, isSafeguarding(ticket.category));
    }
    const status = body.status ?? ticket.status;
    await this.prisma.$transaction(async (tx) => {
      await this.tickets.update(
        ticketId,
        {
          status,
          resolvedAt: resolvedAtFor(status, ticket.resolvedAt, new Date()),
          ...(body.priority ? { priority: body.priority } : {}),
          ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
        },
        tx,
      );
      const changes: Prisma.InputJsonObject = {
        ...(body.status && body.status !== ticket.status
          ? { status: { from: ticket.status, to: body.status } }
          : {}),
        ...(body.priority && body.priority !== ticket.priority
          ? { priority: { from: ticket.priority, to: body.priority } }
          : {}),
        ...(body.assigneeId !== undefined && body.assigneeId !== ticket.assigneeId
          ? { assignee: { from: ticket.assigneeId, to: body.assigneeId } }
          : {}),
      };
      if (Object.keys(changes).length > 0) {
        await this.service.record(actor, 'ticket.updated', ticketId, tx, changes);
      }
    });
    return this.detail(ticketId);
  }

  /**
   * Resolves, closes or takes several tickets. Each goes through the same
   * checks as a single update, so one refusal does not stop the rest.
   */
  async bulk(actor: Actor, body: BulkTicketsBody): Promise<BulkTicketsResultView> {
    const change: UpdateTicketBody =
      body.action === 'assign_me'
        ? { assigneeId: actor.userId }
        : { status: body.action === 'close' ? 'CLOSED' : 'RESOLVED' };
    const results: BulkTicketsResultView['results'] = [];
    for (const ticketId of body.ids) {
      try {
        await this.update(actor, ticketId, change);
        results.push({ id: ticketId, ok: true, code: null });
      } catch (error) {
        if (!(error instanceof DomainError)) {
          throw error;
        }
        results.push({ id: ticketId, ok: false, code: error.code });
      }
    }
    return { results };
  }

  /**
   * Records whether a complaint about an Ustad was substantiated. Verified
   * complaints lower the Ustad's internal quality score (PRD §21).
   */
  async setComplaintOutcome(
    actor: Actor,
    ticketId: string,
    body: ComplaintOutcomeBody,
  ): Promise<StaffTicketDetailView> {
    const ticket = await this.service.loadForStaff(actor, ticketId);
    if (!(COMPLAINT_CATEGORIES as readonly string[]).includes(ticket.category)) {
      throw new InvalidStateError(
        'ticket-not-a-complaint',
        'Only complaints about an Ustad or child-safety reports take a finding.',
      );
    }
    if (body.outcome !== null && !body.note) {
      throw new InvalidInputError(
        'complaint-note-required',
        'Say briefly what the finding rests on.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.ticket.update({
        where: { id: ticketId },
        data:
          body.outcome === null
            ? {
                complaintOutcome: null,
                complaintOutcomeNote: null,
                complaintOutcomeById: null,
                complaintOutcomeAt: null,
              }
            : {
                complaintOutcome: body.outcome,
                complaintOutcomeNote: body.note ?? null,
                complaintOutcomeById: actor.userId,
                complaintOutcomeAt: new Date(),
              },
      });
      await this.service.record(actor, 'ticket.complaint_outcome', ticketId, tx, {
        from: ticket.complaintOutcome,
        to: body.outcome,
      });
    });
    return this.detail(ticketId);
  }

  async attachmentUrl(actor: Actor, ticketId: string, fileId: string): Promise<string> {
    const ticket = await this.service.loadForStaff(actor, ticketId);
    return this.service.attachmentUrl(actor, ticket, fileId, true);
  }

  private async requireAssignable(userId: string, safeguarding: boolean): Promise<void> {
    const [handles, guards] = await Promise.all([
      this.identity.hasPermission(userId, Permission.SupportHandle),
      safeguarding
        ? this.identity.hasPermission(userId, Permission.SupportSafeguarding)
        : Promise.resolve(true),
    ]);
    if (!handles || !guards) {
      throw new InvalidInputError(
        'assignee-not-allowed',
        safeguarding
          ? 'Child-safety tickets can only go to staff with safeguarding access.'
          : 'The assignee must be support staff.',
      );
    }
  }

  private async detail(ticketId: string): Promise<StaffTicketDetailView> {
    const ticket = await this.tickets.findWithMessages(ticketId);
    if (!ticket) {
      throw new Error(`Ticket ${ticketId} vanished`);
    }
    const userIds = [
      ticket.requesterId,
      ...(ticket.assigneeId ? [ticket.assigneeId] : []),
      ...ticket.messages.map((message) => message.authorId),
    ];
    const [files, contacts] = await Promise.all([
      this.storage.findFiles(ticket.messages.flatMap((message) => message.attachmentIds)),
      this.identity.findContacts(userIds),
    ]);
    const names = new Map([...contacts.values()].map((contact) => [contact.id, contact.fullName]));
    const requester = contacts.get(ticket.requesterId);
    return {
      ...toTicketDetail(ticket, ticket.messages, {
        files: new Map(files.map((file) => [file.id, file])),
        names,
        staffView: true,
      }),
      requester: {
        id: ticket.requesterId,
        fullName: requester?.fullName ?? '',
        email: requester?.email ?? null,
        phone: requester?.phone ?? null,
      },
      assigneeName: ticket.assigneeId ? (names.get(ticket.assigneeId) ?? null) : null,
      complaint: ticket.complaintOutcome
        ? {
            outcome: ticket.complaintOutcome,
            note: ticket.complaintOutcomeNote,
            decidedById: ticket.complaintOutcomeById,
            decidedAt: ticket.complaintOutcomeAt?.toISOString() ?? null,
          }
        : null,
      requesterId: ticket.requesterId,
      requesterName: requester?.fullName ?? null,
    };
  }
}
