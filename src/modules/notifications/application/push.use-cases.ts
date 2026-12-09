import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { UnavailableError } from '../../../common/errors/domain-error.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { PushSender } from '../infrastructure/push-sender.js';
import type {
  PushConfigView,
  PushSubscribeBody,
  PushUnsubscribeBody,
} from '../notifications-admin.contracts.js';

/** A subscription that failed this many times in a row is dropped. */
export const MAX_PUSH_FAILURES = 5;
/** Browsers per user; the oldest beyond this is replaced. */
const MAX_SUBSCRIPTIONS_PER_USER = 10;

/** Browser push subscriptions of the signed-in user (PRD §19). */
@Injectable()
export class PushUseCases implements OnApplicationBootstrap {
  private readonly logger = new Logger(PushUseCases.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushSender,
    private readonly jobs: JobRunner,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('notifications.push-cleanup', 6 * 3_600_000, () => this.cleanup());
  }

  async config(actor: Actor): Promise<PushConfigView> {
    const subscriptions = await this.prisma.pushSubscription.count({
      where: { userId: actor.userId },
    });
    return {
      available: this.push.configured,
      publicKey: this.push.publicKey,
      subscriptions,
    };
  }

  /** Saves this browser's subscription; a browser that changes hands moves to the new user. */
  async subscribe(actor: Actor, body: PushSubscribeBody): Promise<PushConfigView> {
    if (!this.push.configured) {
      throw new UnavailableError('push-unavailable', 'Browser notifications are not set up yet.');
    }
    const data = {
      userId: actor.userId,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent: body.userAgent ?? null,
      expiresAt: body.expirationTime ? new Date(body.expirationTime) : null,
      failures: 0,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.pushSubscription.upsert({
        where: { endpoint: body.endpoint },
        create: { endpoint: body.endpoint, ...data },
        update: data,
      });
      const extra = await tx.pushSubscription.findMany({
        where: { userId: actor.userId },
        orderBy: { updatedAt: 'desc' },
        skip: MAX_SUBSCRIPTIONS_PER_USER,
        select: { id: true },
      });
      if (extra.length > 0) {
        await tx.pushSubscription.deleteMany({ where: { id: { in: extra.map((row) => row.id) } } });
      }
    });
    return this.config(actor);
  }

  async unsubscribe(actor: Actor, body: PushUnsubscribeBody): Promise<PushConfigView> {
    await this.prisma.pushSubscription.deleteMany({
      where: { userId: actor.userId, endpoint: body.endpoint },
    });
    return this.config(actor);
  }

  /** Drops subscriptions that expired or keep failing. Returns how many were removed. */
  async cleanup(now: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.pushSubscription.deleteMany({
      where: { OR: [{ expiresAt: { lt: now } }, { failures: { gte: MAX_PUSH_FAILURES } }] },
    });
    if (count > 0) {
      this.logger.log({ removed: count }, 'Removed stale push subscriptions');
    }
    return count;
  }
}
