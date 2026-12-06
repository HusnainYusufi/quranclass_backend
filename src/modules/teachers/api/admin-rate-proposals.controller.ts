import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { RateProposalUseCases } from '../application/rate-proposal.use-cases.js';
import {
  type AdminRateProposalListQuery,
  adminRateProposalListQuerySchema,
  adminRateProposalPageSchema,
  adminRateProposalSchema,
  type AdminRateProposalView,
  type ApproveRateProposalBody,
  approveRateProposalSchema,
  reasonBodySchema,
} from '../teachers.contracts.js';

const id = z.uuid();

/** Staff decide Ustad rate proposals (PRD §17, §40). Approved rates apply to new bookings. */
@ApiTags('admin: teachers')
@ApiBearerAuth()
@RequirePermissions(Permission.TeachersApprove)
@Controller('admin/rate-proposals')
export class AdminRateProposalsController {
  constructor(private readonly proposals: RateProposalUseCases) {}

  @Get()
  @ApiZodResponse(200, adminRateProposalPageSchema)
  list(
    @Query({ schema: adminRateProposalListQuerySchema }) query: AdminRateProposalListQuery,
  ): Promise<Page<AdminRateProposalView>> {
    return this.proposals.listForStaff(query);
  }

  @Get(':id')
  @ApiZodResponse(200, adminRateProposalSchema)
  get(@Param('id', { schema: id }) proposalId: string): Promise<AdminRateProposalView> {
    return this.proposals.getForStaff(proposalId);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiZodResponse(200, adminRateProposalSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) proposalId: string,
    @Body({ schema: approveRateProposalSchema }) body: ApproveRateProposalBody,
  ): Promise<AdminRateProposalView> {
    return this.proposals.approve(actor, proposalId, body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, adminRateProposalSchema)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) proposalId: string,
    @Body({ schema: reasonBodySchema }) body: z.infer<typeof reasonBodySchema>,
  ): Promise<AdminRateProposalView> {
    return this.proposals.reject(actor, proposalId, body.reason);
  }
}
