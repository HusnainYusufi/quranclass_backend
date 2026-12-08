import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvalidInputError, UnavailableError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import type { SmsReceipt, SmsSender } from '../application/sms-sender.js';

const TWILIO_API = 'https://api.twilio.com/2010-04-01';
const TIMEOUT_MS = 10_000;

/** Twilio error codes that mean the number itself cannot get an SMS; retrying will not help. */
const UNREACHABLE_CODES: ReadonlySet<number> = new Set([
  21211, // invalid 'To' number
  21214, // 'To' number cannot be reached
  21408, // permission to send to this region is not enabled
  21610, // the recipient replied STOP
  21612, // 'To' number is not reachable from this sender
  21614, // 'To' number is not a mobile number
]);

/** Path (after the global prefix) Twilio posts delivery updates to. */
export const TWILIO_STATUS_CALLBACK_PATH = '/api/v1/webhooks/twilio/sms-status';

/**
 * Sends SMS through Twilio's REST API with fetch (PRD §5, §19). Urdu text is
 * sent as-is; Twilio encodes it as UCS-2 (70 characters per segment).
 * Credentials: an API key (preferred) or the account auth token.
 */
@Injectable()
export class TwilioSmsSender implements SmsSender {
  private readonly logger = new Logger(TwilioSmsSender.name);
  private readonly accountSid: string;
  private readonly authorization: string;
  private readonly sender: { MessagingServiceSid: string } | { From: string };
  private readonly statusCallback: string;

  constructor(config: ConfigService<Env, true>) {
    const accountSid = config.get('TWILIO_ACCOUNT_SID', { infer: true });
    const authToken = config.get('TWILIO_AUTH_TOKEN', { infer: true });
    const apiKeySid = config.get('TWILIO_API_KEY_SID', { infer: true });
    const apiKeySecret = config.get('TWILIO_API_KEY_SECRET', { infer: true });
    const messagingServiceSid = config.get('TWILIO_MESSAGING_SERVICE_SID', { infer: true });
    const from = config.get('TWILIO_FROM', { infer: true });
    if (!accountSid || !authToken || (!messagingServiceSid && !from)) {
      // The env schema already refuses this; keep the adapter honest anyway.
      throw new Error('Twilio SMS is selected but not configured');
    }
    this.accountSid = accountSid;
    const [user, password] =
      apiKeySid && apiKeySecret ? [apiKeySid, apiKeySecret] : [accountSid, authToken];
    this.authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
    this.sender = messagingServiceSid
      ? { MessagingServiceSid: messagingServiceSid }
      : { From: from! };
    this.statusCallback =
      config.get('API_PUBLIC_URL', { infer: true }).replace(/\/+$/, '') +
      TWILIO_STATUS_CALLBACK_PATH;
  }

  async send(to: string, text: string): Promise<SmsReceipt> {
    const body = new URLSearchParams({
      To: to,
      Body: text,
      StatusCallback: this.statusCallback,
      ...this.sender,
    });
    let response: Response;
    try {
      response = await fetch(`${TWILIO_API}/Accounts/${this.accountSid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: this.authorization,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error({ err: error }, 'Twilio is not reachable');
      throw unavailable();
    }

    const payload = (await response.json().catch(() => null)) as TwilioResponse | null;
    if (response.ok && payload?.sid) {
      return { providerRef: payload.sid };
    }
    const code = typeof payload?.code === 'number' ? payload.code : null;
    this.logger.warn(
      { status: response.status, code, message: payload?.message },
      'Twilio refused an SMS',
    );
    if (code !== null && UNREACHABLE_CODES.has(code)) {
      throw new InvalidInputError(
        'phone-not-reachable',
        'This number cannot receive text messages. Check it and try again.',
        { providerCode: code },
      );
    }
    throw unavailable();
  }
}

interface TwilioResponse {
  readonly sid?: string;
  readonly code?: number;
  readonly message?: string;
}

function unavailable(): UnavailableError {
  return new UnavailableError(
    'sms-unavailable',
    'Text messages cannot be sent right now. Try again shortly.',
  );
}
