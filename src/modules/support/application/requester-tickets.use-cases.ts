import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError, NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Ticket } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { StorageFacade } from '../../storage/index.js';
import {
  requesterCanReply,
  resolvedAtFor,
  statusAfterRequesterReply,
} from '../domain/ticket-rules.js';
import { TicketRepository } from '../infrastructure/ticket.repository.js';
import type {
  CreateTicketBody,
  MyTicketsQuery,
  ReplyBody,
  TicketDetailView,
  TicketSummaryView,
} from '../support.contracts.js';
import { findLinkAccess, TICKET_BOOKING_ACCESS, TICKET_SESSION_ACCESS } from './ticket-links.js';
import { TicketsService } from './tickets.service.js';
import { toTicketDetail, toTicketSummary } from './views.js';

/** The requester's side of support (PRD §22): any logged-in user. */
@Injectable()
export class RequesterTicketsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tickets: TicketRepository,
    private readonly service: TicketsService,
    private readonly storage: StorageFacade,
    private readonly events: EventBus,
    private readonly moduleRef: ModuleRef,
  ) {}

  async create(actor: Actor, body: CreateTicketBody): Promise<TicketDetailView> {
    await this.requireLinks(actor, body);
    await this.service.requireAttachments(actor.userId, body.attachmentIds);
    const ticket = await this.prisma.$transaction((tx) =>
      this.service.open(tx, {
        requesterId: actor.userId,
        authorId: actor.userId,
        category: body.category,
        subject: body.subject,
        body: body.body,
        sessionId: body.sessionId ?? null,
        bookingId: body.bookingId ?? null,
        attachmentIds: body.attachmentIds,
      }),
    );
    return this.detail(actor, ticket.id);
  }

  async list(actor: Actor, query: MyTicketsQuery): Promise<Page<TicketSummaryView>> {
    const rows = await this.tickets.list(
      { requesterId: actor.userId, ...(query.status ? { status: query.status } : {}) },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toTicketSummary), nextCursor: page.nextCursor };
  }

  async get(actor: Actor, ticketId: string): Promise<TicketDetailView> {
    await this.service.loadForRequester(actor, ticketId);
    return this.detail(actor, ticketId);
  }

  async reply(actor: Actor, ticketId: string, body: ReplyBody): Promise<TicketDetailView> {
    const ticket = await this.service.loadForRequester(actor, ticketId);
    if (!requesterCanReply(ticket.status)) {
      throw new InvalidStateError(
        'ticket-closed',
        'This ticket is closed. Please open a new ticket.',
      );
    }
    await this.service.requireAttachments(actor.userId, body.attachmentIds);
    await this.prisma.$transaction(async (tx) => {
      await this.tickets.addMessage(
        {
          ticketId,
          authorId: actor.userId,
          body: body.body,
          internal: false,
          attachmentIds: [...new Set(body.attachmentIds)],
        },
        tx,
      );
      const status = statusAfterRequesterReply(ticket.status);
      await this.tickets.update(
        ticketId,
        { status, resolvedAt: resolvedAtFor(status, ticket.resolvedAt, new Date()) },
        tx,
      );
      await this.events.publish(tx, 'ticket.replied', {
        ticketId,
        requesterId: ticket.requesterId,
        byStaff: false,
      });
    });
    return this.detail(actor, ticketId);
  }

  async attachmentUrl(actor: Actor, ticketId: string, fileId: string): Promise<string> {
    const ticket: Ticket = await this.service.loadForRequester(actor, ticketId);
    return this.service.attachmentUrl(actor, ticket, fileId, false);
  }

  /**
   * A ticket may name only a class or booking the requester takes part in
   * (a guardian counts for their child), so staff never act on a stranger's
   * class from it. Others get the usual 404, so IDs reveal nothing. With no
   * check available, linking is refused.
   */
  private async requireLinks(actor: Actor, body: CreateTicketBody): Promise<void> {
    if (body.sessionId) {
      const access = findLinkAccess(this.moduleRef, TICKET_SESSION_ACCESS);
      if (!access || !(await access.canLink(actor, body.sessionId))) {
        throw new NotFoundError('class-not-found', 'The class does not exist.');
      }
    }
    if (body.bookingId) {
      const access = findLinkAccess(this.moduleRef, TICKET_BOOKING_ACCESS);
      if (!access || !(await access.canLink(actor, body.bookingId))) {
        throw new NotFoundError('booking-not-found', 'The booking does not exist.');
      }
    }
  }

  private async detail(actor: Actor, ticketId: string): Promise<TicketDetailView> {
    const ticket = await this.tickets.findWithMessages(ticketId);
    if (!ticket) {
      throw new Error(`Ticket ${ticketId} vanished`);
    }
    const visible = ticket.messages.filter((message) => !message.internal);
    const files = await this.storage.findFiles(visible.flatMap((message) => message.attachmentIds));
    const names = new Map([[actor.userId, actor.fullName]]);
    return toTicketDetail(ticket, ticket.messages, {
      files: new Map(files.map((file) => [file.id, file])),
      names,
      staffView: false,
    });
  }
}
