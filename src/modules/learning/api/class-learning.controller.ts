import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { AssessmentUseCases } from '../application/assessment.use-cases.js';
import { AssignmentUseCases } from '../application/assignment.use-cases.js';
import {
  type AssessmentBody,
  assessmentBodySchema,
  type AssessmentCorrectionBody,
  assessmentCorrectionSchema,
  assessmentRevisionListSchema,
  type AssessmentRevisionView,
  assessmentSchema,
  type AssessmentView,
  classLessonSchema,
  type ClassLessonView,
  type SessionAssignmentBody,
  sessionAssignmentSchema,
  supervisorNotesSchema,
} from '../learning.contracts.js';

const id = z.uuid();

/** The lesson and assessment of one class (PRD §13, §14, §27). */
@ApiTags('classes: lesson and assessment')
@ApiBearerAuth()
@Controller('classes')
export class ClassLearningController {
  constructor(
    private readonly assignments: AssignmentUseCases,
    private readonly assessments: AssessmentUseCases,
  ) {}

  /** What the classroom reader shows to both participants. */
  @Get(':id/lesson')
  @ApiZodResponse(200, classLessonSchema)
  lesson(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<ClassLessonView> {
    return this.assignments.getClassLesson(actor, sessionId);
  }

  @Put(':id/lesson')
  @ApiZodResponse(200, classLessonSchema)
  setLesson(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: sessionAssignmentSchema }) body: SessionAssignmentBody,
  ): Promise<ClassLessonView> {
    return this.assignments.setForSession(actor, sessionId, body);
  }

  @Get(':id/assessment')
  @ApiZodResponse(200, assessmentSchema)
  assessment(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<AssessmentView> {
    return this.assessments.get(actor, sessionId);
  }

  /** The audited corrections, newest first (the Ustad and staff). */
  @Get(':id/assessment/revisions')
  @ApiZodResponse(200, assessmentRevisionListSchema)
  revisions(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<{ items: AssessmentRevisionView[] }> {
    return this.assessments.revisions(actor, sessionId);
  }

  /** Save a draft. */
  @Put(':id/assessment')
  @ApiZodResponse(200, assessmentSchema)
  saveDraft(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: assessmentBodySchema }) body: AssessmentBody,
  ): Promise<AssessmentView> {
    return this.assessments.saveDraft(actor, sessionId, body);
  }

  /** PRD §27: save the given fields and submit. */
  @Post(':id/assessment')
  @HttpCode(200)
  @ApiZodResponse(200, assessmentSchema)
  saveAndSubmit(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: assessmentBodySchema }) body: AssessmentBody,
  ): Promise<AssessmentView> {
    return this.assessments.submit(actor, sessionId, body);
  }

  /** Submit the saved draft as it is. */
  @Post(':id/assessment/submit')
  @HttpCode(200)
  @ApiZodResponse(200, assessmentSchema)
  submit(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<AssessmentView> {
    return this.assessments.submit(actor, sessionId, undefined);
  }

  /** Correct a submitted assessment; the reason and previous values are kept. */
  @Patch(':id/assessment')
  @ApiZodResponse(200, assessmentSchema)
  correct(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: assessmentCorrectionSchema }) body: AssessmentCorrectionBody,
  ): Promise<AssessmentView> {
    return this.assessments.correct(actor, sessionId, body);
  }

  @Put(':id/assessment/supervisor-notes')
  @RequirePermissions(Permission.AssessmentsReview)
  @ApiZodResponse(200, assessmentSchema)
  supervisorNotes(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: supervisorNotesSchema }) body: z.infer<typeof supervisorNotesSchema>,
  ): Promise<AssessmentView> {
    return this.assessments.setSupervisorNotes(actor, sessionId, body.supervisorNotes ?? null);
  }
}
