import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { type Actor, CurrentActor, Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { GuardianConsentUseCases } from '../application/guardian-consent.use-cases.js';
import {
  type ChangeGuardianBody,
  changeGuardianSchema,
  type GuardianConsentView,
  guardianConsentViewSchema,
  type GuardianDecisionView,
  guardianDecisionSchema,
  type GuardianLinkView,
  guardianLinkViewSchema,
  type GuardianRequestView,
  guardianRequestSchema,
} from '../students.contracts.js';

/** Long enough for any well-formed link token, short enough to refuse junk early. */
const tokenSchema = z.string().min(10).max(160);

/** The signed-in minor's side: their guardian, resending the link, naming another guardian. */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/guardian')
export class MyGuardianController {
  constructor(private readonly consent: GuardianConsentUseCases) {}

  @Get()
  @ApiZodResponse(200, guardianConsentViewSchema)
  view(@CurrentActor() actor: Actor): Promise<GuardianConsentView> {
    return this.consent.view(actor);
  }

  /** Only before a guardian has confirmed. Sends the new guardian a link. */
  @Put()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiZodResponse(200, guardianConsentViewSchema)
  change(
    @CurrentActor() actor: Actor,
    @Body({ schema: changeGuardianSchema }) body: ChangeGuardianBody,
  ): Promise<GuardianConsentView> {
    return this.consent.changeGuardian(actor, body);
  }

  @Post('resend')
  @HttpCode(202)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiZodResponse(202, guardianConsentViewSchema)
  resend(@CurrentActor() actor: Actor): Promise<GuardianConsentView> {
    return this.consent.resend(actor);
  }
}

/** The guardian's side when signed in: requests that name their email. */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/guardian-requests')
export class GuardianRequestsController {
  constructor(private readonly consent: GuardianConsentUseCases) {}

  @Get()
  @ApiZodResponse(200, z.array(guardianRequestSchema))
  list(@CurrentActor() actor: Actor): Promise<GuardianRequestView[]> {
    return this.consent.listForActor(actor);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @ApiZodResponse(200, guardianDecisionSchema)
  confirm(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<GuardianDecisionView> {
    return this.consent.confirmById(actor, id, client);
  }

  @Post(':id/decline')
  @HttpCode(200)
  @ApiZodResponse(200, guardianDecisionSchema)
  decline(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<GuardianDecisionView> {
    return this.consent.declineById(actor, id, client);
  }
}

/** Behind the link emailed and texted to a minor's guardian (PRD §5, §28). */
@ApiTags('guardian consent')
@Controller('guardian-consents')
export class GuardianLinkController {
  constructor(private readonly consent: GuardianConsentUseCases) {}

  @Public()
  @Get(':token')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiZodResponse(200, guardianLinkViewSchema)
  view(@Param('token', { schema: tokenSchema }) token: string): Promise<GuardianLinkView> {
    return this.consent.linkView(token);
  }

  /** No sign-in needed to say no. */
  @Public()
  @Post(':token/decline')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiZodResponse(200, guardianDecisionSchema)
  decline(
    @CurrentClient() client: ClientMeta,
    @Param('token', { schema: tokenSchema }) token: string,
  ): Promise<GuardianDecisionView> {
    return this.consent.declineByLink(token, client);
  }

  /** Confirming links the guardian's own account, which then books and pays. */
  @ApiBearerAuth()
  @Post(':token/confirm')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiZodResponse(200, guardianDecisionSchema)
  confirm(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Param('token', { schema: tokenSchema }) token: string,
  ): Promise<GuardianDecisionView> {
    return this.consent.confirmByLink(actor, token, client);
  }
}
