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
import { AdminQueries } from '../application/admin.queries.js';
import { ApprovalUseCases } from '../application/approval.use-cases.js';
import {
  type AdminTeacherListQuery,
  adminTeacherListQuerySchema,
  adminTeacherPageSchema,
  adminTeacherSchema,
  type AdminTeacherView,
  type ApproveTeacherBody,
  approveTeacherSchema,
  reasonBodySchema,
} from '../teachers.contracts.js';

const id = z.uuid();

@ApiTags('admin: teachers')
@ApiBearerAuth()
@RequirePermissions(Permission.TeachersManage)
@Controller('admin/teachers')
export class AdminTeachersController {
  constructor(
    private readonly queries: AdminQueries,
    private readonly approval: ApprovalUseCases,
  ) {}

  @Get()
  @ApiZodResponse(200, adminTeacherPageSchema)
  list(
    @Query({ schema: adminTeacherListQuerySchema }) query: AdminTeacherListQuery,
  ): Promise<Page<AdminTeacherView>> {
    return this.queries.listTeachers(query);
  }

  /** PRD §27: POST /api/v1/admin/teachers/:id/approve. Delegable (§3). */
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions(Permission.TeachersApprove)
  @ApiZodResponse(200, adminTeacherSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) teacherId: string,
    @Body({ schema: approveTeacherSchema }) body: ApproveTeacherBody,
  ): Promise<AdminTeacherView> {
    return this.approval.approve(actor, teacherId, body);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @ApiZodResponse(200, adminTeacherSchema)
  suspend(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) teacherId: string,
    @Body({ schema: reasonBodySchema }) body: z.infer<typeof reasonBodySchema>,
  ): Promise<AdminTeacherView> {
    return this.approval.changeStatus(actor, teacherId, 'suspend', body.reason);
  }

  @Post(':id/reinstate')
  @HttpCode(200)
  @ApiZodResponse(200, adminTeacherSchema)
  reinstate(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) teacherId: string,
  ): Promise<AdminTeacherView> {
    return this.approval.changeStatus(actor, teacherId, 'reinstate');
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @ApiZodResponse(200, adminTeacherSchema)
  deactivate(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) teacherId: string,
    @Body({ schema: reasonBodySchema }) body: z.infer<typeof reasonBodySchema>,
  ): Promise<AdminTeacherView> {
    return this.approval.changeStatus(actor, teacherId, 'deactivate', body.reason);
  }
}
