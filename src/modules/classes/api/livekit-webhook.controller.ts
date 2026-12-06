import { Controller, Headers, HttpCode, Post, type RawBodyRequest, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../../common/auth/index.js';
import { LiveKitWebhookUseCase } from '../application/livekit-webhook.use-case.js';

/**
 * Receives LiveKit webhooks (participant joined/left). No login: the request
 * is authenticated by the signed Authorization header over the raw body.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('webhooks/livekit')
export class LiveKitWebhookController {
  constructor(private readonly webhook: LiveKitWebhookUseCase) {}

  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('authorization') authorization: string | undefined,
  ): Promise<{ received: true }> {
    await this.webhook.receive(request.rawBody?.toString('utf8'), authorization);
    return { received: true };
  }
}
