import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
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
import { CurriculumUseCases } from '../application/curriculum.use-cases.js';
import {
  type AdminCurriculumListQuery,
  adminCurriculumListQuerySchema,
  type CreateCurriculumBody,
  createCurriculumSchema,
  type CurriculumListQuery,
  curriculumListQuerySchema,
  curriculumPageSchema,
  curriculumSchema,
  type CurriculumSummary,
  type CurriculumView,
  type LessonBody,
  lessonBodySchema,
  reorderLessonsSchema,
  reviewNoteSchema,
  type UpdateCurriculumBody,
  updateCurriculumSchema,
  type UpdateLessonBody,
  updateLessonSchema,
} from '../learning.contracts.js';

const id = z.uuid();

/** Published curricula, for Ustads, learners and parents (PRD §13). */
@ApiTags('curricula')
@ApiBearerAuth()
@Controller('curricula')
export class CurriculaController {
  constructor(private readonly curricula: CurriculumUseCases) {}

  @Get()
  @ApiZodResponse(200, curriculumPageSchema)
  list(
    @Query({ schema: curriculumListQuerySchema }) query: CurriculumListQuery,
  ): Promise<Page<CurriculumSummary>> {
    return this.curricula.listPublished(query);
  }

  @Get(':id')
  @ApiZodResponse(200, curriculumSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
  ): Promise<CurriculumView> {
    return this.curricula.getVisible(actor, curriculumId);
  }
}

/** Authoring: drafts, lessons and the review workflow. */
@ApiTags('admin: curricula')
@ApiBearerAuth()
@RequirePermissions(Permission.CurriculumManage)
@Controller('admin/curricula')
export class AdminCurriculaController {
  constructor(private readonly curricula: CurriculumUseCases) {}

  @Get()
  @ApiZodResponse(200, curriculumPageSchema)
  list(
    @Query({ schema: adminCurriculumListQuerySchema }) query: AdminCurriculumListQuery,
  ): Promise<Page<CurriculumSummary>> {
    return this.curricula.listAll(query);
  }

  @Get(':id')
  @ApiZodResponse(200, curriculumSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
  ): Promise<CurriculumView> {
    return this.curricula.getVisible(actor, curriculumId);
  }

  @Post()
  @ApiZodResponse(201, curriculumSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createCurriculumSchema }) body: CreateCurriculumBody,
  ): Promise<CurriculumView> {
    return this.curricula.create(actor, body);
  }

  @Patch(':id')
  @ApiZodResponse(200, curriculumSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
    @Body({ schema: updateCurriculumSchema }) body: UpdateCurriculumBody,
  ): Promise<CurriculumView> {
    return this.curricula.update(actor, curriculumId, body);
  }

  @Post(':id/submit')
  @HttpCode(200)
  @ApiZodResponse(200, curriculumSchema)
  submit(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
  ): Promise<CurriculumView> {
    return this.curricula.transition(actor, curriculumId, 'submit');
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiZodResponse(200, curriculumSchema)
  archive(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
  ): Promise<CurriculumView> {
    return this.curricula.transition(actor, curriculumId, 'archive');
  }

  @Post(':id/restore')
  @HttpCode(200)
  @ApiZodResponse(200, curriculumSchema)
  restore(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
  ): Promise<CurriculumView> {
    return this.curricula.transition(actor, curriculumId, 'restore');
  }

  @Post(':id/lessons')
  @ApiZodResponse(201, curriculumSchema)
  addLesson(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
    @Body({ schema: lessonBodySchema }) body: LessonBody,
  ): Promise<CurriculumView> {
    return this.curricula.addLesson(actor, curriculumId, body);
  }

  @Patch(':id/lessons/:lessonId')
  @ApiZodResponse(200, curriculumSchema)
  updateLesson(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
    @Param('lessonId', { schema: id }) lessonId: string,
    @Body({ schema: updateLessonSchema }) body: UpdateLessonBody,
  ): Promise<CurriculumView> {
    return this.curricula.updateLesson(actor, curriculumId, lessonId, body);
  }

  @Delete(':id/lessons/:lessonId')
  @ApiZodResponse(200, curriculumSchema)
  removeLesson(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
    @Param('lessonId', { schema: id }) lessonId: string,
  ): Promise<CurriculumView> {
    return this.curricula.removeLesson(actor, curriculumId, lessonId);
  }

  @Post(':id/lessons/reorder')
  @HttpCode(200)
  @ApiZodResponse(200, curriculumSchema)
  reorder(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
    @Body({ schema: reorderLessonsSchema }) body: z.infer<typeof reorderLessonsSchema>,
  ): Promise<CurriculumView> {
    return this.curricula.reorderLessons(actor, curriculumId, body.lessonIds);
  }
}

/**
 * Academic review. Needs curriculum.manage or assessments.review (checked in
 * the use case, with the staff MFA rule), by someone other than the author.
 */
@ApiTags('admin: curricula')
@ApiBearerAuth()
@Controller('admin/curricula')
export class CurriculumReviewController {
  constructor(private readonly curricula: CurriculumUseCases) {}

  @Post(':id/approve')
  @HttpCode(200)
  @ApiZodResponse(200, curriculumSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
    @Body({ schema: reviewNoteSchema }) body: z.infer<typeof reviewNoteSchema>,
  ): Promise<CurriculumView> {
    return this.curricula.transition(actor, curriculumId, 'approve', body.note);
  }

  @Post(':id/request-changes')
  @HttpCode(200)
  @ApiZodResponse(200, curriculumSchema)
  requestChanges(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) curriculumId: string,
    @Body({ schema: reviewNoteSchema }) body: z.infer<typeof reviewNoteSchema>,
  ): Promise<CurriculumView> {
    return this.curricula.transition(actor, curriculumId, 'requestChanges', body.note);
  }
}
