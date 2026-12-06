import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { ApplicantUseCases } from '../application/applicant.use-cases.js';
import {
  type AddQualificationBody,
  addQualificationSchema,
  applicationSchema,
  type ApplicationView,
  type AttachDocumentBody,
  attachDocumentSchema,
  ownApplicationSchema,
  type OwnApplicationView,
  type PayoutAccountBody,
  payoutAccountSchema,
  type StartApplicationBody,
  startApplicationSchema,
  submitApplicationSchema,
  type UpdateApplicationBody,
  updateApplicationSchema,
} from '../teachers.contracts.js';

const id = z.uuid();

/** "Become an Ustad" (PRD §6, §27: POST /api/v1/teacher-applications). */
@ApiTags('teacher applications')
@ApiBearerAuth()
@Controller('teacher-applications')
export class TeacherApplicationsController {
  constructor(private readonly applicant: ApplicantUseCases) {}

  @Post()
  @ApiZodResponse(201, applicationSchema)
  start(
    @CurrentActor() actor: Actor,
    @Body({ schema: startApplicationSchema }) body: StartApplicationBody,
  ): Promise<ApplicationView> {
    return this.applicant.start(actor, body);
  }

  /** The caller's latest application. */
  @Get('me')
  @ApiZodResponse(200, ownApplicationSchema)
  mine(@CurrentActor() actor: Actor): Promise<OwnApplicationView> {
    return this.applicant.getMine(actor);
  }

  @Patch(':id')
  @ApiZodResponse(200, applicationSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: updateApplicationSchema }) body: UpdateApplicationBody,
  ): Promise<ApplicationView> {
    return this.applicant.update(actor, applicationId, body);
  }

  @Post(':id/qualifications')
  @ApiZodResponse(201, applicationSchema)
  addQualification(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: addQualificationSchema }) body: AddQualificationBody,
  ): Promise<ApplicationView> {
    return this.applicant.addQualification(actor, applicationId, body);
  }

  @Delete(':id/qualifications/:qualificationId')
  @ApiZodResponse(200, applicationSchema)
  removeQualification(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Param('qualificationId', { schema: id }) qualificationId: string,
  ): Promise<ApplicationView> {
    return this.applicant.removeQualification(actor, applicationId, qualificationId);
  }

  /** Attach an uploaded file (see POST /files/uploads) as a document. */
  @Post(':id/documents')
  @ApiZodResponse(201, applicationSchema)
  attachDocument(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: attachDocumentSchema }) body: AttachDocumentBody,
  ): Promise<ApplicationView> {
    return this.applicant.attachDocument(actor, applicationId, body);
  }

  @Delete(':id/documents/:documentId')
  @ApiZodResponse(200, applicationSchema)
  removeDocument(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Param('documentId', { schema: id }) documentId: string,
  ): Promise<ApplicationView> {
    return this.applicant.removeDocument(actor, applicationId, documentId);
  }

  @Put(':id/payout-account')
  @ApiZodResponse(200, applicationSchema)
  setPayoutAccount(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: payoutAccountSchema }) body: PayoutAccountBody,
  ): Promise<ApplicationView> {
    return this.applicant.setPayoutAccount(actor, applicationId, body);
  }

  /** Submits for review; accepts the teacher agreement and code of conduct. */
  @Post(':id/submit')
  @HttpCode(200)
  @ApiZodResponse(200, applicationSchema)
  submit(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: submitApplicationSchema }) _body: z.infer<typeof submitApplicationSchema>,
  ): Promise<ApplicationView> {
    return this.applicant.submit(actor, applicationId, client);
  }
}
