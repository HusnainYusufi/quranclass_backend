import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { RateProposalUseCases } from '../application/rate-proposal.use-cases.js';
import {
  type ProposeRatesBody,
  proposeRatesSchema,
  type RateProposalListQuery,
  rateProposalListQuerySchema,
  rateProposalPageSchema,
  rateProposalSchema,
  type RateProposalView,
} from '../teachers.contracts.js';

const id = z.uuid();

/** The Ustad proposes new rates; staff approve them (PRD §6, §17, §40). */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/teacher-profile/rate-proposals')
export class OwnRateProposalsController {
  constructor(private readonly proposals: RateProposalUseCases) {}

  @Post()
  @ApiZodResponse(201, rateProposalSchema)
  propose(
    @CurrentActor() actor: Actor,
    @Body({ schema: proposeRatesSchema }) body: ProposeRatesBody,
  ): Promise<RateProposalView> {
    return this.proposals.propose(actor, body);
  }

  @Get()
  @ApiZodResponse(200, rateProposalPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: rateProposalListQuerySchema }) query: RateProposalListQuery,
  ): Promise<Page<RateProposalView>> {
    return this.proposals.listOwn(actor, query);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiZodResponse(200, rateProposalSchema)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) proposalId: string,
  ): Promise<RateProposalView> {
    return this.proposals.withdraw(actor, proposalId);
  }
}
