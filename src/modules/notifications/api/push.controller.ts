import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { PushUseCases } from '../application/push.use-cases.js';
import {
  type PushConfigView,
  pushConfigSchema,
  type PushSubscribeBody,
  pushSubscribeSchema,
  type PushUnsubscribeBody,
  pushUnsubscribeSchema,
} from '../notifications-admin.contracts.js';

/** Browser notifications for the signed-in user (PRD §19). */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('me/push')
export class PushController {
  constructor(private readonly push: PushUseCases) {}

  /** Whether push is set up, the key to subscribe with, and how many browsers are subscribed. */
  @Get()
  @ApiZodResponse(200, pushConfigSchema)
  config(@CurrentActor() actor: Actor): Promise<PushConfigView> {
    return this.push.config(actor);
  }

  @Post('subscriptions')
  @HttpCode(200)
  @ApiZodResponse(200, pushConfigSchema)
  subscribe(
    @CurrentActor() actor: Actor,
    @Body({ schema: pushSubscribeSchema }) body: PushSubscribeBody,
  ): Promise<PushConfigView> {
    return this.push.subscribe(actor, body);
  }

  /** Removes this browser's subscription (the browser unsubscribes itself as well). */
  @Post('subscriptions/remove')
  @HttpCode(200)
  @ApiZodResponse(200, pushConfigSchema)
  unsubscribe(
    @CurrentActor() actor: Actor,
    @Body({ schema: pushUnsubscribeSchema }) body: PushUnsubscribeBody,
  ): Promise<PushConfigView> {
    return this.push.unsubscribe(actor, body);
  }
}
