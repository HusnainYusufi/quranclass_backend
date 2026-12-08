import { Injectable } from '@nestjs/common';
import type {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';
import { TicketsService } from './application/tickets.service.js';
import { TicketRepository } from './infrastructure/ticket.repository.js';

export interface NewTicket {
  readonly requesterId: string;
  readonly category: TicketCategory;
  readonly priority: TicketPriority;
  readonly subject: string;
  readonly body: string;
  readonly sessionId?: string | null;
  readonly bookingId?: string | null;
  /** The first message is an internal note (staff-opened escalations). */
  readonly internal?: boolean;
}

export interface TicketSummary {
  readonly id: string;
  readonly number: string;
  readonly subject: string;
  readonly category: TicketCategory;
  readonly status: TicketStatus;
  readonly requesterId: string;
  readonly assigneeId: string | null;
}

/** The support module's API: other modules open tickets, for example a moderator escalation. */
@Injectable()
export class SupportFacade {
  constructor(
    private readonly service: TicketsService,
    private readonly tickets: TicketRepository,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Opens a ticket in the caller's transaction; `requesterId` writes the first
   * message. Emits ticket.created.
   */
  async openTicket(tx: Tx, input: NewTicket): Promise<{ id: string; number: string }> {
    const ticket = await this.service.open(tx, {
      requesterId: input.requesterId,
      authorId: input.requesterId,
      category: input.category,
      priority: input.priority,
      subject: input.subject,
      body: input.body,
      sessionId: input.sessionId ?? null,
      bookingId: input.bookingId ?? null,
      internal: input.internal ?? false,
    });
    return { id: ticket.id, number: ticket.number };
  }

  /** Number, subject and people of a ticket, for notifications. */
  /** A Contact page message, for the staff notification. */
  async findContactSummary(
    messageId: string,
    tx?: Tx,
  ): Promise<{ number: string; name: string; topic: string } | null> {
    const message = await (tx ?? this.prisma).contactMessage.findUnique({
      where: { id: messageId },
      select: { number: true, name: true, topic: true, status: true },
    });
    return message && message.status !== 'SPAM'
      ? { number: message.number, name: message.name, topic: message.topic }
      : null;
  }

  async findTicketSummary(ticketId: string, tx?: Tx): Promise<TicketSummary | null> {
    const ticket = await this.tickets.findById(ticketId, tx);
    return ticket
      ? {
          id: ticket.id,
          number: ticket.number,
          subject: ticket.subject,
          category: ticket.category,
          status: ticket.status,
          requesterId: ticket.requesterId,
          assigneeId: ticket.assigneeId,
        }
      : null;
  }
}
