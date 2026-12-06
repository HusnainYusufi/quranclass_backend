import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { ApprovalUseCases } from '../application/approval.use-cases.js';
import {
  acceptAgreementSchema,
  type OwnTeacherProfile,
  ownTeacherProfileSchema,
  type UpdateOwnProfileBody,
  updateOwnProfileSchema,
} from '../teachers.contracts.js';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me/teacher-profile')
export class OwnTeacherProfileController {
  constructor(private readonly approval: ApprovalUseCases) {}

  @Get()
  @ApiZodResponse(200, ownTeacherProfileSchema)
  get(@CurrentActor() actor: Actor): Promise<OwnTeacherProfile> {
    return this.approval.getOwn(actor);
  }

  @Patch()
  @ApiZodResponse(200, ownTeacherProfileSchema)
  update(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateOwnProfileSchema }) body: UpdateOwnProfileBody,
  ): Promise<OwnTeacherProfile> {
    return this.approval.updateOwn(actor, body);
  }

  /** Accept the teacher agreement after approval; publishes the profile. */
  @Post('agreement')
  @HttpCode(200)
  @ApiZodResponse(200, ownTeacherProfileSchema)
  acceptAgreement(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Body({ schema: acceptAgreementSchema }) _body: z.infer<typeof acceptAgreementSchema>,
  ): Promise<OwnTeacherProfile> {
    return this.approval.acceptAgreement(actor, client);
  }
}
