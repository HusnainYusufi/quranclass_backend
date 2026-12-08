import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ForbiddenError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  SecurityEvents,
  SecurityEventType,
} from '../../../infrastructure/security/security-events.js';
import { isValidTwilioSignature } from '../../../infrastructure/sms/twilio-signature.js';
import { TWILIO_STATUS_CALLBACK_PATH } from '../../identity/index.js';

/** Twilio statuses that end a message without delivery. */
const FAILED_STATUSES: ReadonlySet<string> = new Set(['failed', 'undelivered', 'canceled']);

/**
 * Records Twilio delivery-status callbacks on the matching delivery log
 * (PRD §19: delivery status). Requests are authenticated by Twilio's HMAC
 * signature over the public callback URL and the form fields.
 */
@Injectable()
export class SmsStatusUseCase {
  private readonly logger = new Logger(SmsStatusUseCase.name);
  private readonly authToken: string | null;
  private readonly callbackUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly security: SecurityEvents,
    config: ConfigService<Env, true>,
  ) {
    this.authToken =
      config.get('SMS_PROVIDER', { infer: true }) === 'twilio'
        ? (config.get('TWILIO_AUTH_TOKEN', { infer: true }) ?? null)
        : null;
    this.callbackUrl =
      config.get('API_PUBLIC_URL', { infer: true }).replace(/\/+$/, '') +
      TWILIO_STATUS_CALLBACK_PATH;
  }

  async receive(
    rawBody: string | undefined,
    signature: string | undefined,
    ipAddress: string | null,
  ): Promise<void> {
    if (!this.authToken) {
      throw new NotFoundError('not-found', 'Not found.');
    }
    const params = Object.fromEntries(new URLSearchParams(rawBody ?? ''));
    if (!isValidTwilioSignature(this.authToken, this.callbackUrl, params, signature)) {
      await this.security.record({
        type: SecurityEventType.WebhookSignatureInvalid,
        ipAddress,
        metadata: { source: 'twilio' },
      });
      throw new ForbiddenError('webhook-signature-invalid', 'The signature is not valid.');
    }
    const messageSid = params['MessageSid'] ?? params['SmsSid'];
    const status = (params['MessageStatus'] ?? params['SmsStatus'] ?? '').toLowerCase();
    if (!messageSid || !status) {
      return;
    }
    const errorCode = params['ErrorCode'];
    const updated = await this.prisma.deliveryLog.updateMany({
      where: { providerRef: messageSid },
      data: FAILED_STATUSES.has(status)
        ? { providerStatus: status, status: 'FAILED', lastError: `twilio:${errorCode ?? status}` }
        : status === 'delivered'
          ? { providerStatus: status, deliveredAt: new Date() }
          : { providerStatus: status },
    });
    if (updated.count === 0) {
      // Phone codes are not delivery logs; nothing to update for them.
      this.logger.debug({ messageSid, status }, 'SMS status for an untracked message');
    }
  }
}
