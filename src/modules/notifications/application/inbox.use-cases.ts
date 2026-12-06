import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Notification, NotificationChannel } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { LOCKED_CHANNELS } from '../domain/delivery-policy.js';
import type {
  NotificationListQuery,
  NotificationView,
  PreferencesView,
  UpdatePreferencesBody,
} from '../notifications.contracts.js';

const CHANNELS: readonly NotificationChannel[] = ['IN_APP', 'EMAIL', 'SMS', 'PUSH', 'WHATSAPP'];
/** Channels with a working sender today; PUSH and WHATSAPP are planned (PRD §19). */
const AVAILABLE: ReadonlySet<NotificationChannel> = new Set(['IN_APP', 'EMAIL', 'SMS']);

/** The signed-in user's notifications and channel preferences. */
@Injectable()
export class InboxUseCases {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: Actor, query: NotificationListQuery): Promise<Page<NotificationView>> {
    const rows = await this.prisma.notification.findMany({
      where: {
        userId: actor.userId,
        ...(query.unread ? { readAt: null } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toView), nextCursor: page.nextCursor };
  }

  async unreadCount(actor: Actor): Promise<number> {
    return this.prisma.notification.count({ where: { userId: actor.userId, readAt: null } });
  }

  async markRead(actor: Actor, notificationId: string): Promise<NotificationView> {
    const notification = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId: actor.userId },
    });
    if (!notification) {
      throw new NotFoundError('notification-not-found', 'The notification does not exist.');
    }
    if (notification.readAt) {
      return toView(notification);
    }
    return toView(
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: { readAt: new Date() },
      }),
    );
  }

  async markAllRead(actor: Actor): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { userId: actor.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return result.count;
  }

  async preferences(actor: Actor): Promise<PreferencesView> {
    const rows = await this.prisma.notificationPreference.findMany({
      where: { userId: actor.userId },
    });
    const stored = new Map(rows.map((row) => [row.channel, row.enabled]));
    return {
      channels: CHANNELS.map((channel) => ({
        channel,
        enabled: LOCKED_CHANNELS.has(channel) ? true : (stored.get(channel) ?? true),
        locked: LOCKED_CHANNELS.has(channel),
        available: AVAILABLE.has(channel),
      })),
    };
  }

  async updatePreferences(actor: Actor, body: UpdatePreferencesBody): Promise<PreferencesView> {
    const changes = Object.entries(body).filter(
      (entry): entry is [NotificationChannel, boolean] => entry[1] !== undefined,
    );
    await this.prisma.$transaction(
      changes.map(([channel, enabled]) =>
        this.prisma.notificationPreference.upsert({
          where: { userId_channel: { userId: actor.userId, channel } },
          create: { userId: actor.userId, channel, enabled },
          update: { enabled },
        }),
      ),
    );
    return this.preferences(actor);
  }
}

function toView(notification: Notification): NotificationView {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    link: notification.link,
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
  };
}
