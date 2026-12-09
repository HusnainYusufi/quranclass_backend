import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sendNotification, WebPushError } from 'web-push';
import type { Env } from '../../../config/env.js';

export interface PushTarget {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export interface PushMessage {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  /** Replaces an earlier notification with the same tag on the device. */
  readonly tag?: string;
}

/** gone: the subscription no longer exists (delete it); failed: try again later. */
export type PushResult = 'sent' | 'gone' | 'failed';

const TTL_SECONDS = 24 * 3_600;

/** Sends Web Push messages signed with the platform's VAPID keys (PRD §19). */
@Injectable()
export class PushSender {
  private readonly logger = new Logger(PushSender.name);
  private readonly vapid: { publicKey: string; privateKey: string; subject: string } | null;

  constructor(config: ConfigService<Env, true>) {
    const publicKey = config.get('VAPID_PUBLIC_KEY', { infer: true });
    const privateKey = config.get('VAPID_PRIVATE_KEY', { infer: true });
    this.vapid =
      publicKey && privateKey
        ? { publicKey, privateKey, subject: config.get('VAPID_SUBJECT', { infer: true }) }
        : null;
  }

  get configured(): boolean {
    return this.vapid !== null;
  }

  /** The key browsers subscribe with; null while push is off. */
  get publicKey(): string | null {
    return this.vapid?.publicKey ?? null;
  }

  async send(target: PushTarget, message: PushMessage): Promise<PushResult> {
    if (!this.vapid) {
      return 'failed';
    }
    try {
      await sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(message),
        { TTL: TTL_SECONDS, vapidDetails: this.vapid, timeout: 10_000 },
      );
      return 'sent';
    } catch (error) {
      if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
        return 'gone';
      }
      this.logger.warn(
        { status: error instanceof WebPushError ? error.statusCode : null },
        'Push send failed',
      );
      return 'failed';
    }
  }
}
