import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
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
import { VerificationType } from '../../../generated/prisma/enums.js';
import { AdminQueries } from '../application/admin.queries.js';
import { ReviewUseCases } from '../application/review.use-cases.js';
import {
  adminApplicationSchema,
  type AdminApplicationView,
  type ApplicationListQuery,
  applicationListQuerySchema,
  type ApplicationSummary,
  applicationSummaryPageSchema,
  noteSchema,
  reasonBodySchema,
  reviewDocumentSchema,
  verificationCheckBodySchema,
} from '../teachers.contracts.js';

const id = z.uuid();
const urlSchema = z.object({ url: z.url(), expiresInSeconds: z.int() });
const cnicSchema = z.object({ cnic: z.string() });

@ApiTags('admin: teacher applications')
@ApiBearerAuth()
@RequirePermissions(Permission.TeacherApplicationsReview)
@Controller('admin/teacher-applications')
export class AdminTeacherApplicationsController {
  constructor(
    private readonly queries: AdminQueries,
    private readonly review: ReviewUseCases,
  ) {}

  @Get()
  @ApiZodResponse(200, applicationSummaryPageSchema)
  list(
    @Query({ schema: applicationListQuerySchema }) query: ApplicationListQuery,
  ): Promise<Page<ApplicationSummary>> {
    return this.queries.listApplications(query);
  }

  @Get(':id')
  @ApiZodResponse(200, adminApplicationSchema)
  get(@Param('id', { schema: id }) applicationId: string): Promise<AdminApplicationView> {
    return this.queries.getApplication(applicationId);
  }

  @Post(':id/start-review')
  @HttpCode(200)
  @ApiZodResponse(200, adminApplicationSchema)
  async startReview(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
  ) {
    await this.review.startReview(actor, applicationId);
    return this.queries.getApplication(applicationId);
  }

  @Post(':id/request-documents')
  @HttpCode(200)
  @ApiZodResponse(200, adminApplicationSchema)
  async requestDocuments(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: noteSchema }) body: z.infer<typeof noteSchema>,
  ): Promise<AdminApplicationView> {
    await this.review.requestDocuments(actor, applicationId, body.note);
    return this.queries.getApplication(applicationId);
  }

  @Put(':id/checks/:type')
  @ApiZodResponse(200, adminApplicationSchema)
  async recordCheck(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Param('type', { schema: z.enum(VerificationType) }) type: VerificationType,
    @Body({ schema: verificationCheckBodySchema })
    body: z.infer<typeof verificationCheckBodySchema>,
  ): Promise<AdminApplicationView> {
    await this.review.recordCheck(actor, applicationId, type, body.result, body.notes);
    return this.queries.getApplication(applicationId);
  }

  @Post(':id/documents/:documentId/review')
  @HttpCode(200)
  @ApiZodResponse(200, adminApplicationSchema)
  async reviewDocument(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Param('documentId', { schema: id }) documentId: string,
    @Body({ schema: reviewDocumentSchema }) body: z.infer<typeof reviewDocumentSchema>,
  ): Promise<AdminApplicationView> {
    await this.review.reviewDocument(actor, applicationId, documentId, body.status, body.note);
    return this.queries.getApplication(applicationId);
  }

  /** Short-lived link to an identity or qualification document. Audited. */
  @Get(':id/documents/:documentId/download')
  @RequirePermissions(Permission.TeacherApplicationsReview, Permission.TeacherDocumentsRead)
  @ApiZodResponse(200, urlSchema)
  async documentUrl(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Param('documentId', { schema: id }) documentId: string,
  ): Promise<z.infer<typeof urlSchema>> {
    return {
      url: await this.review.documentUrl(actor, applicationId, documentId),
      expiresInSeconds: 300,
    };
  }

  /** The full CNIC number. Audited. */
  @Get(':id/cnic')
  @RequirePermissions(Permission.TeacherApplicationsReview, Permission.TeacherDocumentsRead)
  @ApiZodResponse(200, cnicSchema)
  async cnic(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
  ): Promise<z.infer<typeof cnicSchema>> {
    return { cnic: await this.review.revealCnic(actor, applicationId) };
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, adminApplicationSchema)
  async reject(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: reasonBodySchema }) body: z.infer<typeof reasonBodySchema>,
  ): Promise<AdminApplicationView> {
    await this.review.reject(actor, applicationId, body.reason);
    return this.queries.getApplication(applicationId);
  }
}
