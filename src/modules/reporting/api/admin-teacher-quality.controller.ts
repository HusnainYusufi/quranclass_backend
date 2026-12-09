import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequireAnyPermission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { AuditFacade } from '../../audit/index.js';
import { QualityScoreService } from '../application/quality-score.service.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { TeacherQualityQueries } from '../application/teacher-quality.queries.js';
import {
  type TeacherQualityQuery,
  teacherQualityQuerySchema,
  teacherQualitySchema,
  type TeacherQualityView,
} from '../teacher-quality.contracts.js';

/** Quality inputs staff weigh before re-ranking or suspending an Ustad (PRD §6, §21). */
@ApiTags('admin: teachers')
@ApiBearerAuth()
@Controller('admin/teachers')
export class AdminTeacherQualityController {
  constructor(
    private readonly quality: TeacherQualityQueries,
    private readonly scores: QualityScoreService,
    private readonly audit: AuditFacade,
  ) {}

  @Get(':id/quality')
  @RequireAnyPermission(
    Permission.TeachersManage,
    Permission.TeachersApprove,
    Permission.ReportsRead,
  )
  @ApiZodResponse(200, teacherQualitySchema)
  get(
    @Param('id', { schema: z.uuid() }) teacherId: string,
    @Query({ schema: teacherQualityQuerySchema }) query: TeacherQualityQuery,
  ): Promise<TeacherQualityView> {
    return this.quality.forTeacher(teacherId, query.windowDays);
  }

  /** Recomputes this Ustad's stored quality score now, instead of waiting for the daily job. */
  @Post(':id/quality/recompute')
  @HttpCode(200)
  @RequirePermissions(Permission.TeachersManage)
  @ApiZodResponse(200, teacherQualitySchema)
  async recompute(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) teacherId: string,
  ): Promise<TeacherQualityView> {
    await this.scores.recompute(teacherId);
    await this.audit.record({
      actorId: actor.userId,
      action: 'teacher.quality_score_recomputed',
      entityType: 'teacher',
      entityId: teacherId,
    });
    return this.quality.forTeacher(teacherId, 90);
  }
}
