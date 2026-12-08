import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import type { Page } from '../../../common/http/pagination.js';
import { PaymentsUseCases } from '../application/payments.use-cases.js';
import {
  adminPaymentDetailSchema,
  type AdminPaymentDetailView,
  type AdminPaymentListQuery,
  adminPaymentListQuerySchema,
  adminPaymentPageSchema,
  type AdminPaymentView,
  type PaymentListQuery,
  paymentListQuerySchema,
  paymentPageSchema,
  paymentSchema,
  type PaymentView,
  type ReasonBody,
  reasonBodySchema,
  type SubmitProofBody,
  submitProofSchema,
  type VerifyPaymentBody,
  verifyPaymentSchema,
} from '../finance.contracts.js';

const id = z.uuid();

/** Payers report a transfer with proof (PRD §27: POST /api/v1/payments/proof). */
@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsUseCases) {}

  @Post('proof')
  @Idempotent()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, paymentSchema)
  submit(
    @CurrentActor() actor: Actor,
    @Body({ schema: submitProofSchema }) body: SubmitProofBody,
  ): Promise<PaymentView> {
    return this.payments.submitProof(actor, body);
  }

  @Get()
  @ApiZodResponse(200, paymentPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: paymentListQuerySchema }) query: PaymentListQuery,
  ): Promise<Page<PaymentView>> {
    return this.payments.listMine(actor, query);
  }
}

/** Finance verifies that funds arrived (PRD §27: POST /api/v1/admin/payments/:id/verify). */
@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.PaymentsVerify)
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsUseCases) {}

  /** Defaults to the verification queue (PENDING_VERIFICATION), oldest first. */
  @Get()
  @ApiZodResponse(200, adminPaymentPageSchema)
  list(
    @Query({ schema: adminPaymentListQuerySchema }) query: AdminPaymentListQuery,
  ): Promise<Page<AdminPaymentView>> {
    return this.payments.listAdmin(query);
  }

  @Get(':id')
  @ApiZodResponse(200, adminPaymentDetailSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) paymentId: string,
  ): Promise<AdminPaymentDetailView> {
    return this.payments.getAdmin(actor, paymentId);
  }

  @Post(':id/verify')
  @HttpCode(200)
  @ApiZodResponse(200, adminPaymentDetailSchema)
  verify(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) paymentId: string,
    @Body({ schema: verifyPaymentSchema }) body: VerifyPaymentBody,
  ): Promise<AdminPaymentDetailView> {
    return this.payments.verify(actor, paymentId, body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, adminPaymentDetailSchema)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) paymentId: string,
    @Body({ schema: reasonBodySchema }) body: ReasonBody,
  ): Promise<AdminPaymentDetailView> {
    return this.payments.reject(actor, paymentId, body.reason);
  }
}
