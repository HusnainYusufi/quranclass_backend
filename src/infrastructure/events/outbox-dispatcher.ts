import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import { JobRunner } from '../jobs/job-runner.js';
import { outboxHandlerFailures } from '../observability/metrics.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EventBus } from './event-bus.js';

const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 10;

interface ClaimedEvent {
  id: string;
  type: string;
  payload: unknown;
  attempts: number;
  created_at: Date;
}

/** Delivers outbox events to subscribers. Safe to run in several processes. */
@Injectable()
export class OutboxDispatcher implements OnApplicationBootstrap {
  private readonly logger = new Logger(OutboxDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bus: EventBus,
    private readonly jobs: JobRunner,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('outbox.dispatch', 1_000, () => this.dispatchBatch());
  }

  /** Processes due events. Returns how many were handled; used by tests. */
  async dispatchBatch(): Promise<number> {
    // Claim a batch by pushing availability forward; SKIP LOCKED lets several
    // dispatchers share the table without handling the same event at once.
    const claimed = await this.prisma.$queryRaw<ClaimedEvent[]>`
      UPDATE outbox_events SET available_at = now() + interval '60 seconds', attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM outbox_events
        WHERE processed_at IS NULL AND available_at <= now() AND attempts < ${MAX_ATTEMPTS}
        ORDER BY id LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, type, payload, attempts, created_at`;
    for (const event of claimed) {
      await this.deliver(event);
    }
    return claimed.length;
  }

  private async deliver(event: ClaimedEvent): Promise<void> {
    const done = new Set(
      (
        await this.prisma.eventHandling.findMany({
          where: { eventId: event.id },
          select: { handler: true },
        })
      ).map((row) => row.handler),
    );
    const context = { eventId: event.id, occurredAt: event.created_at };
    let failure: unknown = null;
    for (const subscription of this.bus.handlersFor(event.type)) {
      if (done.has(subscription.name)) {
        continue;
      }
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.eventHandling.create({
            data: { eventId: event.id, handler: subscription.name },
          });
          await subscription.handle(event.payload, tx, context);
        });
      } catch (error) {
        failure = error;
        outboxHandlerFailures.inc({ type: event.type });
        this.logger.error(
          { err: error, eventId: event.id, type: event.type, handler: subscription.name },
          'Event handler failed',
        );
      }
    }
    if (failure === null) {
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date(), lastError: null },
      });
      return;
    }
    // Exponential backoff: 2^attempts seconds, at most 30 minutes.
    const delaySeconds = Math.min(2 ** event.attempts, 1_800);
    await this.prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        availableAt: new Date(Date.now() + delaySeconds * 1_000),
        lastError: (failure instanceof Error ? failure.message : JSON.stringify(failure)).slice(
          0,
          1_000,
        ),
      },
    });
    if (event.attempts >= MAX_ATTEMPTS) {
      // Reported once, when the event gives up; each retry is only logged.
      Sentry.captureException(failure, {
        tags: { outboxEventType: event.type },
        extra: { eventId: event.id },
      });
      this.logger.error({ eventId: event.id, type: event.type }, 'Event gave up after retries');
    }
  }
}
