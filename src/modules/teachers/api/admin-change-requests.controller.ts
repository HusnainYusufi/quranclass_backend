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
import { ChangeRequestUseCases } from '../application/change-requests.use-cases.js';
import {
  type AdminChangeRequestListQuery,
  adminChangeRequestListQuerySchema,
  adminChangeRequestPageSchema,
  adminChangeRequestSchema,
  type AdminChangeRequestView,
  decideChangeRequestSchema,
  fileUrlSchema,
  rejectChangeRequestSchema,
} from '../lifecycle.contracts.js';

const id = z.uuid();

/** Staff decide Ustad change requests (PRD §6, §17). Approval applies the change. */
@ApiTags('admin: teachers')
@ApiBearerAuth()
@RequirePermissions(Permission.TeachersApprove)
@Controller('admin/teacher-change-requests')
export class AdminChangeRequestsController {
  constructor(private readonly changes: ChangeRequestUseCases) {}

  @Get()
  @ApiZodResponse(200, adminChangeRequestPageSchema)
  list(
    @Query({ schema: adminChangeRequestListQuerySchema }) query: AdminChangeRequestListQuery,
  ): Promise<Page<AdminChangeRequestView>> {
    return this.changes.list(query);
  }

  @Get(':id')
  @ApiZodResponse(200, adminChangeRequestSchema)
  get(@Param('id', { schema: id }) requestId: string): Promise<AdminChangeRequestView> {
    return this.changes.get(requestId);
  }

  /**
   * Audited, five-minute link to one file of the request. Files may be CNIC
   * images, so this also needs teacher_documents.read, as the application
   * document downloads do.
   */
  @Get(':id/files/:fileId/url')
  @RequirePermissions(Permission.TeachersApprove, Permission.TeacherDocumentsRead)
  @ApiZodResponse(200, fileUrlSchema)
  fileUrl(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) requestId: string,
    @Param('fileId', { schema: id }) fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return this.changes.fileUrl(actor, requestId, fileId);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiZodResponse(200, adminChangeRequestSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) requestId: string,
    @Body({ schema: decideChangeRequestSchema }) body: z.infer<typeof decideChangeRequestSchema>,
  ): Promise<AdminChangeRequestView> {
    return this.changes.approve(actor, requestId, body.note);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, adminChangeRequestSchema)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) requestId: string,
    @Body({ schema: rejectChangeRequestSchema }) body: z.infer<typeof rejectChangeRequestSchema>,
  ): Promise<AdminChangeRequestView> {
    return this.changes.reject(actor, requestId, body.reason);
  }
}
