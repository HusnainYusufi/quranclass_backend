import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import type { Page } from '../../../common/http/pagination.js';
import { EarningsService } from '../application/earnings.service.js';
import { PayoutsUseCases } from '../application/payouts.use-cases.js';
import { StatementsQueries, teacherStatementCsv } from '../application/statements.queries.js';
import {
  type EarningListQuery,
  earningListQuerySchema,
  earningPageSchema,
  earningsSummarySchema,
  type EarningsSummary,
  type EarningView,
  fileUrlSchema,
  type FileUrlView,
  type PayoutListQuery,
  payoutListQuerySchema,
  payoutPageSchema,
  payoutSchema,
  type PayoutView,
  type RequestWithdrawalBody,
  requestWithdrawalSchema,
  type StatementQuery,
  statementQuerySchema,
  type TeacherStatement,
  teacherStatementSchema,
} from '../finance.contracts.js';

/** The Ustad's earnings per delivered class (ARCHITECTURE §5.6). */
@ApiTags('earnings')
@ApiBearerAuth()
@RequireRoles(Role.Ustad)
@Controller('me/earnings')
export class EarningsController {
  constructor(
    private readonly earnings: EarningsService,
    private readonly statements: StatementsQueries,
  ) {}

  @Get('summary')
  @ApiZodResponse(200, earningsSummarySchema)
  summary(@CurrentActor() actor: Actor): Promise<EarningsSummary> {
    return this.earnings.summary(actor);
  }

  @Get()
  @ApiZodResponse(200, earningPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: earningListQuerySchema }) query: EarningListQuery,
  ): Promise<Page<EarningView>> {
    return this.earnings.list(actor, query);
  }

  /** Earnings statement for a date range (PRD §29), for the print page. */
  @Get('statement')
  @ApiZodResponse(200, teacherStatementSchema)
  statement(
    @CurrentActor() actor: Actor,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<TeacherStatement> {
    return this.statements.teacherStatementMine(actor, query);
  }

  @Get('statement/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="earnings-statement.csv"')
  @ApiProduces('text/csv')
  async statementCsv(
    @CurrentActor() actor: Actor,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<string> {
    return teacherStatementCsv(await this.statements.teacherStatementMine(actor, query));
  }
}

/** PRD §27: POST /api/v1/withdrawals. */
@ApiTags('earnings')
@ApiBearerAuth()
@RequireRoles(Role.Ustad)
@Controller('withdrawals')
export class WithdrawalsController {
  constructor(private readonly payouts: PayoutsUseCases) {}

  @Post()
  @Idempotent()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, payoutSchema)
  request(
    @CurrentActor() actor: Actor,
    @Body({ schema: requestWithdrawalSchema }) body: RequestWithdrawalBody,
  ): Promise<PayoutView> {
    return this.payouts.request(actor, body);
  }

  @Get()
  @ApiZodResponse(200, payoutPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: payoutListQuerySchema }) query: PayoutListQuery,
  ): Promise<Page<PayoutView>> {
    return this.payouts.listMine(actor, query);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodResponse(200, payoutSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) payoutId: string,
  ): Promise<PayoutView> {
    return this.payouts.cancel(actor, payoutId);
  }

  /** A short-lived link to the proof of one of the Ustad's own payouts. */
  @Get(':id/proof')
  @ApiZodResponse(200, fileUrlSchema)
  proof(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) payoutId: string,
  ): Promise<FileUrlView> {
    return this.payouts.proofUrlMine(actor, payoutId);
  }
}
