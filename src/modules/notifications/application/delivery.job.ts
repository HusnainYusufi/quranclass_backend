import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { NotificationChannel, PreferredLanguage } from '../../../generated/prisma/client.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { MailSender } from '../../../infrastructure/mail/mail-sender.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { ClassesFacade } from '../../classes/index.js';
import {
  IdentityFacade,
  SMS_SENDER,
  type SmsSender,
  type UserContact,
} from '../../identity/index.js';
import { MAX_DELIVERY_ATTEMPTS, retryDelaySeconds } from '../domain/delivery-policy.js';
import { buildEmail, buildSms } from '../domain/render.js';
import type { DeliveryPayload } from './notification-writer.js';

const BATCH_SIZE = 50;

interface ClaimedDelivery {
  id: string;
  user_id: string;
  channel: NotificationChannel;
  template_key: string;
  locale: PreferredLanguage;
  payload: DeliveryPayload | null;
  attempts: number;
}

type Outcome =
  { readonly status: 'SENT' } | { readonly status: 'SKIPPED'; readonly reason: string };

/** Sends queued email and SMS deliveries with retries (PRD §19). Safe in several workers. */
@Injectable()
export class DeliveryJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(DeliveryJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly mail: MailSender,
    private readonly identity: IdentityFacade,
    private readonly classes: ClassesFacade,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('notifications.deliver', 5_000, () => this.deliverBatch());
  }

  /** Sends one batch of due deliveries. Returns how many were attempted. */
  async deliverBatch(): Promise<number> {
    // Claiming pushes next_attempt_at 5 minutes ahead (a lease), so a worker
    // that dies mid-send leaves the row to be retried, never lost.
    const claimed = await this.prisma.$queryRaw<ClaimedDelivery[]>`
      UPDATE delivery_logs
      SET attempts = attempts + 1, next_attempt_at = now() + interval '300 seconds', updated_at = now()
      WHERE id IN (
        SELECT id FROM delivery_logs
        WHERE status = 'QUEUED' AND next_attempt_at <= now()
        ORDER BY next_attempt_at LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, user_id, channel, template_key, locale, payload, attempts`;
    if (claimed.length === 0) {
      return 0;
    }
    const contacts = await this.identity.findContacts([
      ...new Set(claimed.map((row) => row.user_id)),
    ]);
    for (const row of claimed) {
      await this.deliverOne(row, contacts.get(row.user_id));
    }
    return claimed.length;
  }

  private async deliverOne(row: ClaimedDelivery, contact: UserContact | undefined): Promise<void> {
    try {
      const outcome = await this.send(row, contact);
      await this.prisma.deliveryLog.update({
        where: { id: row.id },
        data:
          outcome.status === 'SENT'
            ? { status: 'SENT', sentAt: new Date(), lastError: null }
            : { status: 'SKIPPED', lastError: outcome.reason },
      });
    } catch (error) {
      const message = (error instanceof Error ? error.message : JSON.stringify(error)).slice(
        0,
        1_000,
      );
      const failed = row.attempts >= MAX_DELIVERY_ATTEMPTS;
      await this.prisma.deliveryLog.update({
        where: { id: row.id },
        data: failed
          ? { status: 'FAILED', lastError: message }
          : {
              lastError: message,
              nextAttemptAt: new Date(Date.now() + retryDelaySeconds(row.attempts) * 1_000),
            },
      });
      this.logger.warn(
        { deliveryId: row.id, channel: row.channel, attempts: row.attempts, failed },
        'Delivery failed',
      );
    }
  }

  private async send(row: ClaimedDelivery, contact: UserContact | undefined): Promise<Outcome> {
    const payload = row.payload;
    if (!payload || !contact) {
      return { status: 'SKIPPED', reason: 'recipient-or-content-missing' };
    }
    if (payload.sessionId) {
      // Class reminders: never remind about a class that moved or was cancelled.
      const session = await this.classes.getSession(payload.sessionId);
      if (session?.status !== 'SCHEDULED') {
        return { status: 'SKIPPED', reason: 'session-no-longer-scheduled' };
      }
    }
    const rendered = { title: payload.title, body: payload.body };
    switch (row.channel) {
      case 'EMAIL': {
        if (!contact.email) {
          return { status: 'SKIPPED', reason: 'no-email' };
        }
        const email = buildEmail(rendered, payload.url, row.locale);
        await this.mail.send({ to: contact.email, ...email });
        return { status: 'SENT' };
      }
      case 'SMS': {
        if (!contact.phone) {
          return { status: 'SKIPPED', reason: 'no-verified-phone' };
        }
        await this.sms.send(contact.phone, buildSms(rendered, row.locale));
        return { status: 'SENT' };
      }
      case 'IN_APP':
        return { status: 'SENT' };
      default:
        return { status: 'SKIPPED', reason: 'channel-not-supported' };
    }
  }
}
