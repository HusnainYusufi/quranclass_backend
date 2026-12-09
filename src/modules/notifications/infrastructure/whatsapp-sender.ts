import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvalidInputError, UnavailableError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import type { PreferredLanguage } from '../../../generated/prisma/enums.js';

const TWILIO_API = 'https://api.twilio.com/2010-04-01';
const TIMEOUT_MS = 10_000;
/** Twilio codes meaning this number cannot get WhatsApp messages from us; no retry. */
const UNREACHABLE_CODES: ReadonlySet<number> = new Set([21211, 21614, 63003, 63024, 63032]);

export interface WhatsAppMessage {
  readonly title: string;
  readonly body: string;
  readonly url: string;
}

/**
 * WhatsApp through Twilio (PRD §19). Messages a business starts must use a
 * template Meta approved, so each language has one generic Content template
 * with {{1}} title, {{2}} body and {{3}} link (docs/ops/integrations.md).
 */
@Injectable()
export class WhatsAppSender {
  private readonly logger = new Logger(WhatsAppSender.name);
  private readonly config: {
    accountSid: string;
    authorization: string;
    from: string;
    contentSid: Record<PreferredLanguage, string>;
  } | null;

  constructor(config: ConfigService<Env, true>) {
    const accountSid = config.get('TWILIO_ACCOUNT_SID', { infer: true });
    const authToken = config.get('TWILIO_AUTH_TOKEN', { infer: true });
    const keySid = config.get('TWILIO_API_KEY_SID', { infer: true });
    const keySecret = config.get('TWILIO_API_KEY_SECRET', { infer: true });
    const from = config.get('TWILIO_WHATSAPP_FROM', { infer: true });
    const en = config.get('TWILIO_WHATSAPP_CONTENT_SID_EN', { infer: true });
    const ur = config.get('TWILIO_WHATSAPP_CONTENT_SID_UR', { infer: true });
    const on = config.get('WHATSAPP_PROVIDER', { infer: true }) === 'twilio';
    if (!on || !accountSid || !authToken || !from || !en || !ur) {
      this.config = null;
      return;
    }
    const [user, password] = keySid && keySecret ? [keySid, keySecret] : [accountSid, authToken];
    this.config = {
      accountSid,
      authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
      from,
      contentSid: { en, ur },
    };
  }

  get configured(): boolean {
    return this.config !== null;
  }

  async send(
    phone: string,
    message: WhatsAppMessage,
    locale: PreferredLanguage,
  ): Promise<{ providerRef: string }> {
    if (!this.config) {
      throw new UnavailableError('whatsapp-unavailable', 'WhatsApp is not set up.');
    }
    const body = new URLSearchParams({
      To: `whatsapp:${phone}`,
      From: this.config.from,
      ContentSid: this.config.contentSid[locale],
      ContentVariables: JSON.stringify({
        1: message.title.slice(0, 200),
        2: message.body.slice(0, 900),
        3: message.url,
      }),
    });
    let response: Response;
    try {
      response = await fetch(`${TWILIO_API}/Accounts/${this.config.accountSid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: this.config.authorization,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error({ err: error }, 'Twilio is not reachable');
      throw new UnavailableError('whatsapp-unavailable', 'WhatsApp cannot be reached right now.');
    }
    const payload = (await response.json().catch(() => null)) as {
      sid?: string;
      code?: number;
      message?: string;
    } | null;
    if (response.ok && payload?.sid) {
      return { providerRef: payload.sid };
    }
    const code = typeof payload?.code === 'number' ? payload.code : null;
    this.logger.warn({ status: response.status, code }, 'Twilio refused a WhatsApp message');
    if (code !== null && UNREACHABLE_CODES.has(code)) {
      throw new InvalidInputError(
        'whatsapp-not-reachable',
        'This number cannot receive WhatsApp messages from us.',
        { providerCode: code },
      );
    }
    throw new UnavailableError('whatsapp-unavailable', 'WhatsApp cannot be reached right now.');
  }
}
