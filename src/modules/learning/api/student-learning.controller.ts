import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type Page, type PageQuery, pageQuerySchema } from '../../../common/http/pagination.js';
import { AssignmentUseCases } from '../application/assignment.use-cases.js';
import { CertificateUseCases } from '../application/certificate.use-cases.js';
import { ProgressQueries } from '../application/progress.queries.js';
import {
  type AssignmentListQuery,
  assignmentListQuerySchema,
  assignmentPageSchema,
  assignmentSchema,
  type AssignmentView,
  certificatePageSchema,
  type CertificateView,
  progressSchema,
  type ProgressView,
  type StudentAssignmentBody,
  studentAssignmentSchema,
  type UpdateAssignmentBody,
  updateAssignmentSchema,
} from '../learning.contracts.js';

const id = z.uuid();

/** A learner's progress, homework and certificates (PRD §14, §15, §27). */
@ApiTags('students: learning')
@ApiBearerAuth()
@Controller('students')
export class StudentLearningController {
  constructor(
    private readonly progress: ProgressQueries,
    private readonly assignments: AssignmentUseCases,
    private readonly certificates: CertificateUseCases,
  ) {}

  /** PRD §27: GET /api/v1/students/:id/progress. */
  @Get(':id/progress')
  @ApiZodResponse(200, progressSchema)
  getProgress(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
  ): Promise<ProgressView> {
    return this.progress.get(actor, studentId);
  }

  @Get(':id/assignments')
  @ApiZodResponse(200, assignmentPageSchema)
  listAssignments(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Query({ schema: assignmentListQuerySchema }) query: AssignmentListQuery,
  ): Promise<Page<AssignmentView>> {
    return this.assignments.listForStudent(actor, studentId, query);
  }

  @Post(':id/assignments')
  @ApiZodResponse(201, assignmentSchema)
  assign(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Body({ schema: studentAssignmentSchema }) body: StudentAssignmentBody,
  ): Promise<AssignmentView> {
    return this.assignments.createForStudent(actor, studentId, body);
  }

  @Get(':id/certificates')
  @ApiZodResponse(200, certificatePageSchema)
  listCertificates(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Query({ schema: pageQuerySchema }) query: PageQuery,
  ): Promise<Page<CertificateView>> {
    return this.certificates.listForStudent(actor, studentId, query);
  }
}

/** Changes to an open assignment by the Ustad who set it. */
@ApiTags('students: learning')
@ApiBearerAuth()
@Controller('assignments')
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentUseCases) {}

  @Patch(':id')
  @ApiZodResponse(200, assignmentSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) assignmentId: string,
    @Body({ schema: updateAssignmentSchema }) body: UpdateAssignmentBody,
  ): Promise<AssignmentView> {
    return this.assignments.update(actor, assignmentId, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodResponse(200, assignmentSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) assignmentId: string,
  ): Promise<AssignmentView> {
    return this.assignments.cancel(actor, assignmentId);
  }
}
