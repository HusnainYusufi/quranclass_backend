import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../../../common/auth/decorators.js';
import type { Actor } from '../../../common/auth/principal.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { ConsentsUseCases } from '../application/consents.use-cases.js';
import {
  type AcceptConsentsBody,
  acceptConsentsSchema,
  type ConsentOverview,
  consentOverviewSchema,
} from '../identity.contracts.js';

/** The caller's consents: what they accepted, what changed, and withdrawal (PRD §28). */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/consents')
export class MeConsentsController {
  constructor(private readonly consents: ConsentsUseCases) {}

  @Get()
  @ApiZodResponse(200, consentOverviewSchema)
  list(@CurrentActor() actor: Actor): Promise<ConsentOverview> {
    return this.consents.overview(actor);
  }

  /** Accepts the versions in force now, for example after the terms changed. */
  @Post()
  @HttpCode(200)
  @ApiZodResponse(200, consentOverviewSchema)
  accept(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Body({ schema: acceptConsentsSchema }) body: AcceptConsentsBody,
  ): Promise<ConsentOverview> {
    return this.consents.accept(actor, body, client);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiZodResponse(200, consentOverviewSchema)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<ConsentOverview> {
    return this.consents.withdraw(actor, id);
  }
}
