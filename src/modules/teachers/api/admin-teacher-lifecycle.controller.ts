import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequireAnyPermission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { LifecycleUseCases } from '../application/lifecycle.use-cases.js';
import {
  adminTeacherDetailSchema,
  type AdminTeacherDetailView,
  type RerankTeacherBody,
  rerankTeacherSchema,
  safeguardingSuspendSchema,
} from '../lifecycle.contracts.js';
import { adminTeacherSchema, type AdminTeacherView } from '../teachers.contracts.js';

const id = z.uuid();

/**
 * One approved Ustad (PRD §6, §17, §20): the full record, rank re-evaluation
 * and the emergency safeguarding suspension. Each route names its own
 * permissions, so safeguarding staff can suspend without managing Ustads.
 */
@ApiTags('admin: teachers')
@ApiBearerAuth()
@Controller('admin/teachers')
export class AdminTeacherLifecycleController {
  constructor(private readonly lifecycle: LifecycleUseCases) {}

  /** Safeguarding staff open it from a child-safety ticket to suspend at once. */
  @Get(':id')
  @RequireAnyPermission(
    Permission.TeachersManage,
    Permission.TeachersApprove,
    Permission.SupportSafeguarding,
  )
  @ApiZodResponse(200, adminTeacherDetailSchema)
  get(@Param('id', { schema: id }) teacherId: string): Promise<AdminTeacherDetailView> {
    return this.lifecycle.detail(teacherId);
  }

  /** A new internal rank after a quality review or as a correction, kept in history. */
  @Post(':id/rank')
  @HttpCode(200)
  @RequirePermissions(Permission.TeachersApprove)
  @ApiZodResponse(200, adminTeacherSchema)
  rerank(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) teacherId: string,
    @Body({ schema: rerankTeacherSchema }) body: RerankTeacherBody,
  ): Promise<AdminTeacherView> {
    return this.lifecycle.rerank(actor, teacherId, body);
  }

  /**
   * Immediate suspension pending a child-safety investigation (PRD §20, §28):
   * live rooms close, future classes are cancelled and a safeguarding ticket opens.
   */
  @Post(':id/safeguarding-suspend')
  @HttpCode(200)
  @RequireAnyPermission(Permission.TeachersManage, Permission.SupportSafeguarding)
  @ApiZodResponse(200, adminTeacherSchema)
  safeguardingSuspend(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) teacherId: string,
    @Body({ schema: safeguardingSuspendSchema }) body: z.infer<typeof safeguardingSuspendSchema>,
  ): Promise<AdminTeacherView> {
    return this.lifecycle.safeguardingSuspend(actor, teacherId, body.reason);
  }
}
