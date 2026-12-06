import { Injectable, Logger } from '@nestjs/common';
import type { EventPayload, EventType } from '../../common/events/event-types.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../prisma/prisma.service.js';

export interface EventContext {
  readonly eventId: string;
  readonly occurredAt: Date;
}

export type EventHandler<T extends EventType> = (
  payload: EventPayload<T>,
  tx: Tx,
  context: EventContext,
) => Promise<void>;

interface Subscription {
  readonly name: string;
  readonly handle: (payload: unknown, tx: Tx, context: EventContext) => Promise<void>;
}

/**
 * Transactional outbox (ARCHITECTURE §4.4). `publish` writes the event in the
 * caller's transaction, so it exists only if the change committed. The
 * dispatcher job delivers it to each subscriber at least once; each handler
 * runs in its own transaction together with a row in `event_handlings`, so
 * its database effects happen exactly once.
 */
@Injectable()
export class EventBus {
  private readonly logger = new Logger(EventBus.name);
  private readonly subscriptions = new Map<string, Subscription[]>();

  async publish<T extends EventType>(tx: Tx, type: T, payload: EventPayload<T>): Promise<void> {
    await tx.outboxEvent.create({
      data: { type, payload: payload as unknown as Prisma.InputJsonValue },
    });
  }

  /**
   * Registers a handler. `name` must be unique and stable: it is stored to
   * remember which handlers already processed an event.
   */
  subscribe<T extends EventType>(type: T, name: string, handler: EventHandler<T>): void {
    const list = this.subscriptions.get(type) ?? [];
    if (list.some((subscription) => subscription.name === name)) {
      throw new Error(`Duplicate event handler "${name}" for ${type}`);
    }
    list.push({ name, handle: handler as Subscription['handle'] });
    this.subscriptions.set(type, list);
    this.logger.debug(`Subscribed ${name} to ${type}`);
  }

  handlersFor(type: string): readonly Subscription[] {
    return this.subscriptions.get(type) ?? [];
  }
}
