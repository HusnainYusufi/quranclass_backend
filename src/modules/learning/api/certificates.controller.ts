import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  Public,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { CertificateUseCases } from '../application/certificate.use-cases.js';
import {
  type AdminCertificateListQuery,
  adminCertificateListQuerySchema,
  type ApproveCertificateBody,
  approveCertificateSchema,
  certificatePageSchema,
  certificateReasonSchema,
  certificateSchema,
  type CertificateVerification,
  certificateVerificationSchema,
  type CertificateView,
  type RequestCertificateBody,
  requestCertificateSchema,
} from '../learning.contracts.js';
import { normalizeVerificationCode } from '../domain/verification-code.js';

const id = z.uuid();
/** Accepts any case, spaces and dashes; normalised to the stored form. */
const code = z
  .string()
  .max(40)
  .transform((value, ctx) => {
    const normalized = normalizeVerificationCode(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'A verification code is 10 letters and digits.' });
      return z.NEVER;
    }
    return normalized;
  });

/** Certificates (PRD §15): requests by the Ustad or staff; public verification by QR. */
@ApiTags('certificates')
@Controller('certificates')
export class CertificatesController {
  constructor(private readonly certificates: CertificateUseCases) {}

  /** Public: the QR code on a certificate opens this. */
  @Public()
  @Get('verify/:code')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiZodResponse(200, certificateVerificationSchema)
  verify(
    @Param('code', { schema: code }) verificationCode: string,
  ): Promise<CertificateVerification> {
    return this.certificates.verify(verificationCode);
  }

  @ApiBearerAuth()
  @Post()
  @ApiZodResponse(201, certificateSchema)
  request(
    @CurrentActor() actor: Actor,
    @Body({ schema: requestCertificateSchema }) body: RequestCertificateBody,
  ): Promise<CertificateView> {
    return this.certificates.request(actor, body);
  }

  @ApiBearerAuth()
  @Get(':id')
  @ApiZodResponse(200, certificateSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) certificateId: string,
  ): Promise<CertificateView> {
    return this.certificates.get(actor, certificateId);
  }
}

/** Approval desk (certificates.approve). Hifz certificates are never issued automatically (AC-38). */
@ApiTags('admin: certificates')
@ApiBearerAuth()
@RequirePermissions(Permission.CertificatesApprove)
@Controller('admin/certificates')
export class AdminCertificatesController {
  constructor(private readonly certificates: CertificateUseCases) {}

  @Get()
  @ApiZodResponse(200, certificatePageSchema)
  list(
    @Query({ schema: adminCertificateListQuerySchema }) query: AdminCertificateListQuery,
  ): Promise<Page<CertificateView>> {
    return this.certificates.adminList(query);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiZodResponse(200, certificateSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) certificateId: string,
    @Body({ schema: approveCertificateSchema }) body: ApproveCertificateBody,
  ): Promise<CertificateView> {
    return this.certificates.approve(actor, certificateId, body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, certificateSchema)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) certificateId: string,
    @Body({ schema: certificateReasonSchema }) body: z.infer<typeof certificateReasonSchema>,
  ): Promise<CertificateView> {
    return this.certificates.reject(actor, certificateId, body.reason);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @ApiZodResponse(200, certificateSchema)
  revoke(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) certificateId: string,
    @Body({ schema: certificateReasonSchema }) body: z.infer<typeof certificateReasonSchema>,
  ): Promise<CertificateView> {
    return this.certificates.revoke(actor, certificateId, body.reason);
  }
}
