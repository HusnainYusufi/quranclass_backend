import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { type Actor, Permission } from '../../../common/auth/index.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { ContactMessage, Prisma } from '../../../generated/prisma/client.js';
import { FieldEncryption } from '../../../infrastructure/crypto/field-encryption.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { MailSender } from '../../../infrastructure/mail/mail-sender.js';
import { NumberSequences } from '../../../infrastructure/numbering/number-sequences.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import type {
  ContactMessageBody,
  ContactMessagesQuery,
  ContactMessageView,
  ContactReceipt,
  UpdateContactMessageBody,
} from '../contact.contracts.js';
import {
  contactConfirmationEmail,
  DUPLICATE_WINDOW_MS,
  isSafeguardingTopic,
  sameMessage,
} from '../domain/contact-rules.js';

function notFound(): NotFoundError {
  return new NotFoundError('contact-message-not-found', 'This message does not exist.');
}

/**
 * The public Contact page (PRD §4) and the staff inbox for it. Visitors have
 * no account, so this is a separate inbox from tickets; staff reply by email.
 */
@Injectable()
export class ContactUseCases implements OnModuleInit {
  private readonly logger = new Logger(ContactUseCases.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: NumberSequences,
    private readonly bus: EventBus,
    private readonly crypto: FieldEncryption,
    private readonly mail: MailSender,
    private readonly identity: IdentityFacade,
    private readonly audit: AuditFacade,
  ) {}

  onModuleInit(): void {
    // The visitor's confirmation, sent after the message committed (at least once).
    this.bus.subscribe('contact.received', 'support.contact-confirmation', async (payload, tx) => {
      const message = await tx.contactMessage.findUnique({ where: { id: payload.messageId } });
      if (!message || message.status === 'SPAM') {
        return;
      }
      const email = contactConfirmationEmail({
        number: message.number,
        locale: message.locale,
        topic: message.topic,
      });
      await this.mail.send({ to: message.email, ...email });
    });
  }

  async submit(body: ContactMessageBody, client: ClientMeta): Promise<ContactReceipt> {
    const receivedAt = new Date();
    if (body.website) {
      // A bot filled the hidden field: look successful, store nothing.
      this.logger.warn('Contact form honeypot filled; message dropped');
      return { number: 'MSG-000000', receivedAt: receivedAt.toISOString() };
    }
    const recent = await this.prisma.contactMessage.findMany({
      where: {
        email: body.email,
        createdAt: { gte: new Date(receivedAt.getTime() - DUPLICATE_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    const duplicate = recent.find((message) => sameMessage(message.message, body.message));
    if (duplicate) {
      return { number: duplicate.number, receivedAt: duplicate.createdAt.toISOString() };
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const message = await tx.contactMessage.create({
        data: {
          number: await this.numbers.plain(tx, 'MSG'),
          name: body.name,
          email: body.email,
          phone: body.phone ?? null,
          topic: body.topic,
          message: body.message,
          locale: body.locale,
          ipHash: client.ipAddress ? this.crypto.blindIndex('contact-ip', client.ipAddress) : null,
          userAgent: client.userAgent,
        },
      });
      await this.bus.publish(tx, 'contact.received', {
        messageId: message.id,
        topic: message.topic,
      });
      return message;
    });
    return { number: created.number, receivedAt: created.createdAt.toISOString() };
  }

  async list(actor: Actor, query: ContactMessagesQuery): Promise<Page<ContactMessageView>> {
    const where: Prisma.ContactMessageWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.topic ? { topic: query.topic } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { email: { contains: query.q, mode: 'insensitive' } },
              { number: { equals: query.q.toUpperCase() } },
            ],
          }
        : {}),
    };
    if (!actor.permissions.has(Permission.SupportSafeguarding)) {
      if (query.topic === 'SAFEGUARDING') {
        return { items: [], nextCursor: null };
      }
      where.topic = query.topic ?? { not: 'SAFEGUARDING' };
    }
    const rows = await this.prisma.contactMessage.findMany({
      where: { ...where, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: await this.views(page.items), nextCursor: page.nextCursor };
  }

  async get(actor: Actor, id: string): Promise<ContactMessageView> {
    const message = await this.visible(actor, id, this.prisma);
    const [view] = await this.views([message]);
    if (!view) {
      throw notFound();
    }
    return view;
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateContactMessageBody,
  ): Promise<ContactMessageView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.visible(actor, id, tx);
      const status = body.status ?? before.status;
      const handled = status !== 'NEW';
      await tx.contactMessage.update({
        where: { id },
        data: {
          status,
          ...(body.staffNote !== undefined ? { staffNote: body.staffNote } : {}),
          handledById: handled ? actor.userId : null,
          handledAt: handled ? (before.status === status ? before.handledAt : new Date()) : null,
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'contact_message.updated',
          entityType: 'ContactMessage',
          entityId: id,
          metadata: {
            number: before.number,
            statusBefore: before.status,
            statusAfter: status,
            noteChanged: body.staffNote !== undefined,
          },
        },
        tx,
      );
    });
    return this.get(actor, id);
  }

  private async visible(actor: Actor, id: string, tx: Tx): Promise<ContactMessage> {
    const message = await tx.contactMessage.findUnique({ where: { id } });
    if (
      !message ||
      (isSafeguardingTopic(message.topic) && !actor.permissions.has(Permission.SupportSafeguarding))
    ) {
      throw notFound();
    }
    return message;
  }

  private async views(messages: readonly ContactMessage[]): Promise<ContactMessageView[]> {
    const handlerIds = [
      ...new Set(
        messages.map((message) => message.handledById).filter((id): id is string => id !== null),
      ),
    ];
    const handlers = handlerIds.length > 0 ? await this.identity.findContacts(handlerIds) : null;
    return messages.map((message) => ({
      id: message.id,
      number: message.number,
      name: message.name,
      email: message.email,
      phone: message.phone,
      topic: message.topic,
      message: message.message,
      locale: message.locale,
      status: message.status,
      staffNote: message.staffNote,
      handledBy: message.handledById
        ? {
            id: message.handledById,
            name: handlers?.get(message.handledById)?.fullName ?? '',
          }
        : null,
      handledAt: message.handledAt?.toISOString() ?? null,
      createdAt: message.createdAt.toISOString(),
    }));
  }
}
