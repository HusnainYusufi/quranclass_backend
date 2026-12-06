import { Injectable } from '@nestjs/common';
import type { Prisma, Ticket, TicketMessage } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

export type TicketWithMessages = Ticket & { messages: TicketMessage[] };

@Injectable()
export class TicketRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string, tx: Tx = this.prisma): Promise<Ticket | null> {
    return tx.ticket.findUnique({ where: { id } });
  }

  findWithMessages(id: string): Promise<TicketWithMessages | null> {
    return this.prisma.ticket.findUnique({
      where: { id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
  }

  /** Newest first: `cursor` is the last ID of the previous page. */
  list(where: Prisma.TicketWhereInput, cursor: string | undefined, limit: number) {
    return this.prisma.ticket.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }

  create(data: Prisma.TicketUncheckedCreateInput, tx: Tx): Promise<Ticket> {
    return tx.ticket.create({ data });
  }

  addMessage(data: Prisma.TicketMessageUncheckedCreateInput, tx: Tx): Promise<TicketMessage> {
    return tx.ticketMessage.create({ data });
  }

  update(id: string, data: Prisma.TicketUncheckedUpdateInput, tx: Tx): Promise<Ticket> {
    return tx.ticket.update({ where: { id }, data });
  }

  /** The message that carries this attachment on this ticket, if any. */
  findMessageWithAttachment(ticketId: string, fileId: string): Promise<TicketMessage | null> {
    return this.prisma.ticketMessage.findFirst({
      where: { ticketId, attachmentIds: { has: fileId } },
    });
  }
}
