import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.js';
import type { NotificationChannel, Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade } from '../../identity/index.js';
import { channelsFor, dedupeKey, portalUrl } from '../domain/delivery-policy.js';
import { renderTemplate, type TemplateData } from '../domain/render.js';
import { TEMPLATES, type TemplateKey } from '../domain/templates.js';

export interface SendInput {
  readonly userIds: readonly (string | null | undefined)[];
  readonly template: TemplateKey;
  readonly data: TemplateData;
  /** Portal path without the language prefix, for example "/app/classes/<id>". */
  readonly link: string | null;
  /** Unique per message; the user and channel are appended. */
  readonly dedupeBase: string;
  /** For class reminders: the delivery job re-checks the session before sending. */
  readonly sessionId?: string;
}

/** Stored on each queued delivery; the job sends it as is. */
export interface DeliveryPayload {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly sessionId?: string;
}

/**
 * Writes in-app notifications and queues email and SMS deliveries in the
 * caller's transaction (PRD §19). Each (message, user, channel) is written
 * once: repeats with the same dedupe key are ignored.
 */
@Injectable()
export class NotificationWriter {
  private readonly logger = new Logger(NotificationWriter.name);
  private readonly portalBase: string;

  constructor(
    private readonly identity: IdentityFacade,
    config: ConfigService<Env, true>,
  ) {
    this.portalBase = config.get('PORTAL_URL', { infer: true });
  }

  /** Returns how many users were notified for the first time. */
  async send(tx: Tx, input: SendInput): Promise<number> {
    const userIds = [
      ...new Set(input.userIds.filter((id): id is string => typeof id === 'string' && id !== '')),
    ];
    if (userIds.length === 0) {
      return 0;
    }
    const template = TEMPLATES[input.template];
    const [contacts, disabledRows] = await Promise.all([
      this.identity.findContacts(userIds),
      tx.notificationPreference.findMany({
        where: { userId: { in: userIds }, enabled: false },
        select: { userId: true, channel: true },
      }),
    ]);
    const disabled = new Map<string, Set<NotificationChannel>>();
    for (const row of disabledRows) {
      const set = disabled.get(row.userId) ?? new Set<NotificationChannel>();
      set.add(row.channel);
      disabled.set(row.userId, set);
    }

    const planned = userIds.flatMap((userId) => {
      const contact = contacts.get(userId);
      if (!contact) {
        this.logger.warn({ userId, template: input.template }, 'Recipient not found');
        return [];
      }
      const channels = channelsFor(template.channels, disabled.get(userId) ?? new Set());
      return channels.map((channel) => ({
        userId,
        channel,
        locale: contact.preferredLanguage,
        timeZone: contact.timezone,
        fullName: contact.fullName,
        key: dedupeKey(input.dedupeBase, userId, channel),
      }));
    });
    if (planned.length === 0) {
      return 0;
    }
    const existing = new Set(
      (
        await tx.deliveryLog.findMany({
          where: { dedupeKey: { in: planned.map((item) => item.key) } },
          select: { dedupeKey: true },
        })
      ).map((row) => row.dedupeKey),
    );
    const fresh = planned.filter((item) => !existing.has(item.key));
    if (fresh.length === 0) {
      return 0;
    }

    const now = new Date();
    const logs: Prisma.DeliveryLogCreateManyInput[] = [];
    const inApp: Prisma.NotificationCreateManyInput[] = [];
    for (const item of fresh) {
      const rendered = renderTemplate(
        template,
        { ...input.data, recipientName: item.fullName },
        { locale: item.locale, timeZone: item.timeZone },
      );
      const payload: DeliveryPayload = {
        title: rendered.title,
        body: rendered.body,
        url: portalUrl(this.portalBase, item.locale, input.link),
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      };
      if (item.channel === 'IN_APP') {
        inApp.push({
          userId: item.userId,
          type: input.template,
          title: rendered.title,
          body: rendered.body,
          link: input.link,
          data: input.data as Prisma.InputJsonValue,
        });
      }
      logs.push({
        userId: item.userId,
        channel: item.channel,
        templateKey: input.template,
        locale: item.locale,
        dedupeKey: item.key,
        payload: payload as unknown as Prisma.InputJsonValue,
        // In-app notifications are delivered by being written.
        ...(item.channel === 'IN_APP' ? { status: 'SENT' as const, sentAt: now } : {}),
      });
    }
    // No skipDuplicates: a concurrent writer makes this fail and the caller
    // retries, after which the keys above are found and skipped.
    await tx.deliveryLog.createMany({ data: logs });
    if (inApp.length > 0) {
      await tx.notification.createMany({ data: inApp });
    }
    return new Set(fresh.map((item) => item.userId)).size;
  }
}
