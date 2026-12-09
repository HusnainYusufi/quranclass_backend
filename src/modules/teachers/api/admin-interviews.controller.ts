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
import { ReviewUseCases } from '../application/review.use-cases.js';
import { interviewNoShowSchema } from '../lifecycle.contracts.js';
import {
  adminInterviewPageSchema,
  type AdminInterviewView,
  type InterviewAssessmentBody,
  interviewAssessmentSchema,
  type InterviewListQuery,
  interviewListQuerySchema,
  interviewSchema,
  type InterviewView,
  reasonBodySchema,
  type ScheduleInterviewBody,
  scheduleInterviewSchema,
} from '../teachers.contracts.js';

/** PRD §27: POST /api/v1/admin/interviews. */
@ApiTags('admin: interviews')
@ApiBearerAuth()
@RequirePermissions(Permission.InterviewsManage)
@Controller('admin/interviews')
export class AdminInterviewsController {
  constructor(
    private readonly review: ReviewUseCases,
    private readonly queries: AdminQueries,
  ) {}

  /** The interviews board: filter by status, interviewer and schedule window. */
  @Get()
  @ApiZodResponse(200, adminInterviewPageSchema)
  list(
    @Query({ schema: interviewListQuerySchema }) query: InterviewListQuery,
  ): Promise<Page<AdminInterviewView>> {
    return this.queries.listInterviews(query);
  }

  @Post()
  @ApiZodResponse(201, interviewSchema)
  schedule(
    @CurrentActor() actor: Actor,
    @Body({ schema: scheduleInterviewSchema }) body: ScheduleInterviewBody,
  ): Promise<InterviewView> {
    return this.review.scheduleInterview(actor, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodResponse(200, interviewSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) interviewId: string,
    @Body({ schema: reasonBodySchema }) body: z.infer<typeof reasonBodySchema>,
  ): Promise<InterviewView> {
    return this.review.cancelInterview(actor, interviewId, body.reason);
  }

  /** The applicant did not come; the application goes back to review. */
  @Post(':id/no-show')
  @HttpCode(200)
  @ApiZodResponse(200, interviewSchema)
  noShow(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) interviewId: string,
    @Body({ schema: interviewNoShowSchema }) body: z.infer<typeof interviewNoShowSchema>,
  ): Promise<InterviewView> {
    return this.review.markNoShow(actor, interviewId, body.note);
  }

  @Post(':id/assessment')
  @HttpCode(200)
  @ApiZodResponse(200, interviewSchema)
  assess(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) interviewId: string,
    @Body({ schema: interviewAssessmentSchema }) body: InterviewAssessmentBody,
  ): Promise<InterviewView> {
    return this.review.submitAssessment(actor, interviewId, body);
  }
}
