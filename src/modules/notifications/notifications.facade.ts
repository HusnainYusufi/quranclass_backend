import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Tx } from '../../infrastructure/prisma/prisma.service.js';
import { NotificationWriter } from './application/notification-writer.js';
import { isTemplateKey } from './domain/templates.js';

export interface NotifyInput {
  readonly userId: string;
  /** Template key, for example "booking_request.created". */
  readonly template: string;
  readonly data: Readonly<Record<string, string | number | null>>;
  /** Portal path, for example "/app/bookings/<id>". */
  readonly link?: string;
  /** Stops repeats; defaults to template + data hash per user. */
  readonly dedupeKey?: string;
}

/**
 * The notifications module's API. Most notifications come from domain events
 * the module subscribes to; this is for direct calls.
 */
@Injectable()
export class NotificationsFacade {
  constructor(private readonly writer: NotificationWriter) {}

  /** Writes the in-app notification and queues email/SMS per the user's preferences. */
  async notify(tx: Tx, input: NotifyInput): Promise<void> {
    if (!isTemplateKey(input.template)) {
      throw new Error(`Unknown notification template "${input.template}"`);
    }
    const dedupeBase =
      input.dedupeKey ??
      `${input.template}:${createHash('sha256').update(JSON.stringify(input.data)).digest('hex').slice(0, 32)}`;
    await this.writer.send(tx, {
      userIds: [input.userId],
      template: input.template,
      data: input.data,
      link: input.link ?? null,
      dedupeBase,
    });
  }
}
