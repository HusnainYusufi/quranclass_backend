import { Controller, Headers, HttpCode, Post, type RawBodyRequest, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../../common/auth/index.js';
import { SmsStatusUseCase } from '../application/sms-status.use-case.js';

/**
 * Twilio delivery-status callbacks (form-encoded). No login: Twilio signs
 * each request with the account auth token.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('webhooks/twilio')
export class SmsStatusWebhookController {
  constructor(private readonly status: SmsStatusUseCase) {}

  @Post('sms-status')
  @HttpCode(204)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-twilio-signature') signature: string | undefined,
  ): Promise<void> {
    await this.status.receive(
      request.rawBody?.toString('utf8'),
      signature,
      request.ip?.replace(/^::ffff:/, '') ?? null,
    );
  }
}
