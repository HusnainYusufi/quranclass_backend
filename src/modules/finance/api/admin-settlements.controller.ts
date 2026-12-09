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
import { LedgerQueries } from '../application/ledger.queries.js';
import { PayoutsUseCases } from '../application/payouts.use-cases.js';
import { RefundsUseCases } from '../application/refunds.use-cases.js';
import {
  type AdminPayoutListQuery,
  adminPayoutListQuerySchema,
  adminPayoutPageSchema,
  adminPayoutSchema,
  type AdminPayoutView,
  type CreateRefundBody,
  createRefundSchema,
  fileUrlSchema,
  type FileUrlView,
  type JournalListQuery,
  journalListQuerySchema,
  journalPageSchema,
  type JournalView,
  type MarkPayoutPaidBody,
  markPayoutPaidSchema,
  type MarkRefundPaidBody,
  markRefundPaidSchema,
  payoutBatchResultSchema,
  type PayoutBatchResult,
  type ReasonBody,
  reasonBodySchema,
  type RefundListQuery,
  refundListQuerySchema,
  refundPageSchema,
  refundSchema,
  type RefundView,
  trialBalanceSchema,
  type TrialBalance,
} from '../finance.contracts.js';

const id = z.uuid();
/** A settlement cycle key: `2026-W50` (weekly) or `2026-12` (monthly). */
const cycleKey = z.string().regex(/^\d{4}-(W\d{2}|\d{2})$/);

@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.PayoutsManage)
@Controller('admin/payouts')
export class AdminPayoutsController {
  constructor(private readonly payouts: PayoutsUseCases) {}

  @Get()
  @ApiZodResponse(200, adminPayoutPageSchema)
  list(
    @Query({ schema: adminPayoutListQuerySchema }) query: AdminPayoutListQuery,
  ): Promise<Page<AdminPayoutView>> {
    return this.payouts.listAdmin(query);
  }

  @Get(':id')
  @ApiZodResponse(200, adminPayoutSchema)
  get(@Param('id', { schema: id }) payoutId: string): Promise<AdminPayoutView> {
    return this.payouts.getAdmin(payoutId);
  }

  /** A short-lived link to the payout proof (audited). */
  @Get(':id/proof')
  @ApiZodResponse(200, fileUrlSchema)
  proof(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) payoutId: string,
  ): Promise<FileUrlView> {
    return this.payouts.proofUrlAdmin(actor, payoutId);
  }

  /** Approves every requested withdrawal of one settlement cycle (the payout batch). */
  @Post('batches/:cycleKey/approve')
  @HttpCode(200)
  @ApiZodResponse(200, payoutBatchResultSchema)
  approveBatch(
    @CurrentActor() actor: Actor,
    @Param('cycleKey', { schema: cycleKey }) key: string,
  ): Promise<PayoutBatchResult> {
    return this.payouts.approveBatch(actor, key);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiZodResponse(200, adminPayoutSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) payoutId: string,
  ): Promise<AdminPayoutView> {
    return this.payouts.approve(actor, payoutId);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, adminPayoutSchema)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) payoutId: string,
    @Body({ schema: reasonBodySchema }) body: ReasonBody,
  ): Promise<AdminPayoutView> {
    return this.payouts.reject(actor, payoutId, body.reason);
  }

  @Post(':id/mark-paid')
  @HttpCode(200)
  @ApiZodResponse(200, adminPayoutSchema)
  markPaid(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) payoutId: string,
    @Body({ schema: markPayoutPaidSchema }) body: MarkPayoutPaidBody,
  ): Promise<AdminPayoutView> {
    return this.payouts.markPaid(actor, payoutId, body);
  }
}

@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.RefundsManage)
@Controller('admin/refunds')
export class AdminRefundsController {
  constructor(private readonly refunds: RefundsUseCases) {}

  @Get()
  @ApiZodResponse(200, refundPageSchema)
  list(
    @Query({ schema: refundListQuerySchema }) query: RefundListQuery,
  ): Promise<Page<RefundView>> {
    return this.refunds.list(query);
  }

  @Get(':id')
  @ApiZodResponse(200, refundSchema)
  get(@Param('id', { schema: id }) refundId: string): Promise<RefundView> {
    return this.refunds.get(refundId);
  }

  /** A refund outside a cancellation, for example after a dispute. */
  @Post()
  @ApiZodResponse(201, refundSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createRefundSchema }) body: CreateRefundBody,
  ): Promise<RefundView> {
    return this.refunds.createManual(actor, body);
  }

  @Post(':id/mark-paid')
  @HttpCode(200)
  @ApiZodResponse(200, refundSchema)
  markPaid(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) refundId: string,
    @Body({ schema: markRefundPaidSchema }) body: MarkRefundPaidBody,
  ): Promise<RefundView> {
    return this.refunds.markPaid(actor, refundId, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodResponse(200, refundSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) refundId: string,
    @Body({ schema: reasonBodySchema }) body: ReasonBody,
  ): Promise<RefundView> {
    return this.refunds.cancel(actor, refundId, body.reason);
  }
}

@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.LedgerRead)
@Controller('admin/ledger')
export class AdminLedgerController {
  constructor(private readonly ledger: LedgerQueries) {}

  @Get('journals')
  @ApiZodResponse(200, journalPageSchema)
  journals(
    @Query({ schema: journalListQuerySchema }) query: JournalListQuery,
  ): Promise<Page<JournalView>> {
    return this.ledger.journals(query);
  }

  @Get('trial-balance')
  @ApiZodResponse(200, trialBalanceSchema)
  trialBalance(): Promise<TrialBalance> {
    return this.ledger.trialBalance();
  }
}
