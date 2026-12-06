import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Permission, RequirePermissions } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { AssessmentUseCases } from '../application/assessment.use-cases.js';
import {
  type AdminAssessmentListQuery,
  adminAssessmentListQuerySchema,
  adminAssessmentPageSchema,
  adminAssessmentSchema,
  type AdminAssessmentView,
} from '../learning.contracts.js';

/** Academic supervision of assessments, with private supervisor notes. */
@ApiTags('admin: assessments')
@ApiBearerAuth()
@RequirePermissions(Permission.AssessmentsReview)
@Controller('admin/assessments')
export class AdminAssessmentsController {
  constructor(private readonly assessments: AssessmentUseCases) {}

  @Get()
  @ApiZodResponse(200, adminAssessmentPageSchema)
  list(
    @Query({ schema: adminAssessmentListQuerySchema }) query: AdminAssessmentListQuery,
  ): Promise<Page<AdminAssessmentView>> {
    return this.assessments.adminList(query);
  }

  @Get(':id')
  @ApiZodResponse(200, adminAssessmentSchema)
  get(@Param('id', { schema: z.uuid() }) assessmentId: string): Promise<AdminAssessmentView> {
    return this.assessments.adminGet(assessmentId);
  }
}
