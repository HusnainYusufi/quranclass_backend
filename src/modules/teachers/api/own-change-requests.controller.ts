import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import type { Page } from '../../../common/http/pagination.js';
import { ChangeRequestUseCases } from '../application/change-requests.use-cases.js';
import {
  type ChangeRequestListQuery,
  changeRequestListQuerySchema,
  changeRequestPageSchema,
  changeRequestSchema,
  type ChangeRequestView,
  type CreateChangeRequestBody,
  createChangeRequestSchema,
} from '../lifecycle.contracts.js';

const id = z.uuid();

/**
 * An approved Ustad asks to change verified data: profile details,
 * qualifications, photo, intro video or identity documents (PRD §6, §17).
 */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/teacher-profile/change-requests')
export class OwnChangeRequestsController {
  constructor(private readonly changes: ChangeRequestUseCases) {}

  @Post()
  @Idempotent()
  @ApiZodResponse(201, changeRequestSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createChangeRequestSchema }) body: CreateChangeRequestBody,
  ): Promise<ChangeRequestView> {
    return this.changes.create(actor, body);
  }

  @Get()
  @ApiZodResponse(200, changeRequestPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: changeRequestListQuerySchema }) query: ChangeRequestListQuery,
  ): Promise<Page<ChangeRequestView>> {
    return this.changes.listOwn(actor, query);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiZodResponse(200, changeRequestSchema)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) requestId: string,
  ): Promise<ChangeRequestView> {
    return this.changes.withdraw(actor, requestId);
  }
}
