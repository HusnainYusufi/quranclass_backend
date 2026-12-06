import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Permission } from '../../../common/auth/permissions.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import type {
  FileObject,
  Prisma,
  Ticket,
  TicketCategory,
  TicketPriority,
} from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { NumberSequences } from '../../../infrastructure/numbering/number-sequences.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { StorageFacade } from '../../storage/index.js';
import { defaultPriority, isSafeguarding } from '../domain/ticket-rules.js';
import { TicketRepository } from '../infrastructure/ticket.repository.js';

export const ATTACHMENT_URL_TTL_SECONDS = 5 * 60;

export interface OpenTicketInput {
  readonly requesterId: string;
  /** Who wrote the first message; the requester unless staff opened it for them. */
  readonly authorId: string;
  readonly category: TicketCategory;
  readonly priority?: TicketPriority;
  readonly subject: string;
  readonly body: string;
  readonly sessionId?: string | null;
  readonly bookingId?: string | null;
  readonly internal?: boolean;
  readonly attachmentIds?: readonly string[];
}

/** Ticket operations shared by the requester and staff use cases and the facade. */
@Injectable()
export class TicketsService {
  constructor(
    private readonly tickets: TicketRepository,
    private readonly storage: StorageFacade,
    private readonly numbers: NumberSequences,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
  ) {}

  /** Checks that every attachment was uploaded by the author for support and is ready. */
  async requireAttachments(authorId: string, fileIds: readonly string[]): Promise<FileObject[]> {
    const unique = [...new Set(fileIds)];
    return Promise.all(
      unique.map((fileId) => this.storage.requireAttachable(fileId, authorId, 'TICKET_ATTACHMENT')),
    );
  }

  async open(tx: Tx, input: OpenTicketInput): Promise<Ticket> {
    const ticket = await this.tickets.create(
      {
        number: await this.numbers.plain(tx, 'TKT'),
        requesterId: input.requesterId,
        category: input.category,
        priority: input.priority ?? defaultPriority(input.category),
        subject: input.subject,
        sessionId: input.sessionId ?? null,
        bookingId: input.bookingId ?? null,
      },
      tx,
    );
    await this.tickets.addMessage(
      {
        ticketId: ticket.id,
        authorId: input.authorId,
        body: input.body,
        internal: input.internal ?? false,
        attachmentIds: [...new Set(input.attachmentIds ?? [])],
      },
      tx,
    );
    await this.events.publish(tx, 'ticket.created', {
      ticketId: ticket.id,
      requesterId: ticket.requesterId,
      category: ticket.category,
    });
    await this.audit.record(
      {
        actorId: input.authorId,
        action: 'ticket.created',
        entityType: 'ticket',
        entityId: ticket.id,
        metadata: { number: ticket.number, category: ticket.category },
      },
      tx,
    );
    return ticket;
  }

  /** A ticket staff may see: child-safety tickets need support.safeguarding (404 otherwise). */
  async loadForStaff(actor: Actor, ticketId: string): Promise<Ticket> {
    const ticket = await this.tickets.findById(ticketId);
    if (!ticket || !staffCanSee(actor, ticket.category)) {
      throw ticketNotFound();
    }
    return ticket;
  }

  /** The requester's own ticket (404 for anyone else's). */
  async loadForRequester(actor: Actor, ticketId: string): Promise<Ticket> {
    const ticket = await this.tickets.findById(ticketId);
    if (!ticket || ticket.requesterId !== actor.userId) {
      throw ticketNotFound();
    }
    return ticket;
  }

  async attachmentUrl(
    actor: Actor,
    ticket: Ticket,
    fileId: string,
    staffView: boolean,
  ): Promise<string> {
    const message = await this.tickets.findMessageWithAttachment(ticket.id, fileId);
    if (!message || (message.internal && !staffView)) {
      throw new NotFoundError('attachment-not-found', 'The attachment does not exist.');
    }
    const url = await this.storage.downloadUrl(fileId, ATTACHMENT_URL_TTL_SECONDS, true);
    if (isSafeguarding(ticket.category)) {
      await this.audit.record({
        actorId: actor.userId,
        action: 'ticket.attachment_viewed',
        entityType: 'ticket',
        entityId: ticket.id,
        metadata: { fileId },
      });
    }
    return url;
  }

  record(
    actor: Actor,
    action: string,
    ticketId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.userId,
        action,
        entityType: 'ticket',
        entityId: ticketId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}

export function staffCanSee(actor: Actor, category: TicketCategory): boolean {
  return !isSafeguarding(category) || actor.permissions.has(Permission.SupportSafeguarding);
}

export function ticketNotFound(): NotFoundError {
  return new NotFoundError('ticket-not-found', 'The ticket does not exist.');
}
