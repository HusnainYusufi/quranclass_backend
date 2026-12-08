import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiProduces, ApiTags } from '@nestjs/swagger';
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
import { AdjustmentsUseCases } from '../application/adjustments.use-cases.js';
import { CreditsService } from '../application/credits.service.js';
import { DisputesUseCases } from '../application/disputes.use-cases.js';
import {
  payerStatementCsv,
  reconciliationCsv,
  StatementsQueries,
  teacherStatementCsv,
} from '../application/statements.queries.js';
import { UnappliedPaymentsUseCases } from '../application/unapplied.use-cases.js';
import {
  type AdjustmentListQuery,
  adjustmentListQuerySchema,
  adjustmentPageSchema,
  adjustmentSchema,
  type AdjustmentView,
  type AdminCreditListQuery,
  adminCreditListQuerySchema,
  type ApproveAdjustmentBody,
  approveAdjustmentSchema,
  creditAccountSchema,
  type CreditAccountView,
  type CreditListQuery,
  creditListQuerySchema,
  type CreateAdjustmentBody,
  createAdjustmentSchema,
  type DisputeListQuery,
  disputeListQuerySchema,
  disputePageSchema,
  disputeSchema,
  type DisputeView,
  type OpenDisputeBody,
  openDisputeSchema,
  type PayerStatement,
  payerStatementSchema,
  type ReasonBody,
  reasonBodySchema,
  type ReconciliationQuery,
  reconciliationQuerySchema,
  reconciliationSchema,
  type ReconciliationView,
  type ResolveDisputeBody,
  resolveDisputeSchema,
  type SettleUnappliedBody,
  settleUnappliedSchema,
  type StatementQuery,
  statementQuerySchema,
  type TeacherStatement,
  teacherStatementSchema,
  unappliedPaymentPageSchema,
  unappliedPaymentSchema,
  type UnappliedPaymentView,
} from '../finance.contracts.js';

const id = z.uuid();
const CSV = 'text/csv; charset=utf-8';
const unappliedQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/** Ledger adjustments with maker-checker (PRD §9, AC-26). */
@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.RefundsManage)
@Controller('admin/adjustments')
export class AdminAdjustmentsController {
  constructor(private readonly adjustments: AdjustmentsUseCases) {}

  @Get()
  @ApiZodResponse(200, adjustmentPageSchema)
  list(
    @Query({ schema: adjustmentListQuerySchema }) query: AdjustmentListQuery,
  ): Promise<Page<AdjustmentView>> {
    return this.adjustments.list(query);
  }

  @Get(':id')
  @ApiZodResponse(200, adjustmentSchema)
  get(@Param('id', { schema: id }) adjustmentId: string): Promise<AdjustmentView> {
    return this.adjustments.get(adjustmentId);
  }

  /** Requests an adjustment; a different staff member must approve it. */
  @Post()
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, adjustmentSchema)
  request(
    @CurrentActor() actor: Actor,
    @Body({ schema: createAdjustmentSchema }) body: CreateAdjustmentBody,
  ): Promise<AdjustmentView> {
    return this.adjustments.request(actor, body);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(200, adjustmentSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) adjustmentId: string,
    @Body({ schema: approveAdjustmentSchema }) body: ApproveAdjustmentBody,
  ): Promise<AdjustmentView> {
    return this.adjustments.approve(actor, adjustmentId, body.note);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, adjustmentSchema)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) adjustmentId: string,
    @Body({ schema: reasonBodySchema }) body: ReasonBody,
  ): Promise<AdjustmentView> {
    return this.adjustments.reject(actor, adjustmentId, body.reason);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodResponse(200, adjustmentSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) adjustmentId: string,
  ): Promise<AdjustmentView> {
    return this.adjustments.cancel(actor, adjustmentId);
  }
}

/** Payment disputes (PRD §9 "Disputed"). */
@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.RefundsManage)
@Controller('admin/disputes')
export class AdminDisputesController {
  constructor(private readonly disputes: DisputesUseCases) {}

  @Get()
  @ApiZodResponse(200, disputePageSchema)
  list(
    @Query({ schema: disputeListQuerySchema }) query: DisputeListQuery,
  ): Promise<Page<DisputeView>> {
    return this.disputes.list(query);
  }

  @Get(':id')
  @ApiZodResponse(200, disputeSchema)
  get(@Param('id', { schema: id }) disputeId: string): Promise<DisputeView> {
    return this.disputes.get(disputeId);
  }

  @Post()
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, disputeSchema)
  open(
    @CurrentActor() actor: Actor,
    @Body({ schema: openDisputeSchema }) body: OpenDisputeBody,
  ): Promise<DisputeView> {
    return this.disputes.open(actor, body);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(200, disputeSchema)
  resolve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) disputeId: string,
    @Body({ schema: resolveDisputeSchema }) body: ResolveDisputeBody,
  ): Promise<DisputeView> {
    return this.disputes.resolve(actor, disputeId, body);
  }
}

/** Money paid for a booking already released or cancelled (PRD §9 "late payment"). */
@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.RefundsManage)
@Controller('admin/finance/unapplied')
export class AdminUnappliedController {
  constructor(private readonly unapplied: UnappliedPaymentsUseCases) {}

  @Get()
  @ApiZodResponse(200, unappliedPaymentPageSchema)
  list(
    @Query({ schema: unappliedQuerySchema }) query: z.infer<typeof unappliedQuerySchema>,
  ): Promise<Page<UnappliedPaymentView>> {
    return this.unapplied.list(query);
  }

  @Post(':invoiceId/settle')
  @HttpCode(200)
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(200, unappliedPaymentSchema)
  settle(
    @CurrentActor() actor: Actor,
    @Param('invoiceId', { schema: id }) invoiceId: string,
    @Body({ schema: settleUnappliedSchema }) body: SettleUnappliedBody,
  ): Promise<UnappliedPaymentView> {
    return this.unapplied.settle(actor, invoiceId, body);
  }
}

/** Reconciliation, statements of any payer or Ustad, and credit accounts (read-only). */
@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.LedgerRead)
@Controller('admin/finance')
export class AdminFinanceReportsController {
  constructor(
    private readonly statements: StatementsQueries,
    private readonly creditAccounts: CreditsService,
  ) {}

  @Get('reconciliation')
  @ApiZodResponse(200, reconciliationSchema)
  reconciliation(
    @Query({ schema: reconciliationQuerySchema }) query: ReconciliationQuery,
  ): Promise<ReconciliationView> {
    return this.statements.reconciliation(query);
  }

  @Get('reconciliation/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="reconciliation.csv"')
  @ApiProduces('text/csv')
  async reconciliationCsv(
    @Query({ schema: reconciliationQuerySchema }) query: ReconciliationQuery,
  ): Promise<string> {
    return reconciliationCsv(await this.statements.reconciliation(query));
  }

  @Get('statements/payers/:userId')
  @ApiZodResponse(200, payerStatementSchema)
  payerStatement(
    @Param('userId', { schema: id }) userId: string,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<PayerStatement> {
    return this.statements.payerStatement(userId, query);
  }

  @Get('statements/payers/:userId/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="statement.csv"')
  @ApiProduces('text/csv')
  async payerStatementCsv(
    @Param('userId', { schema: id }) userId: string,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<string> {
    return payerStatementCsv(await this.statements.payerStatement(userId, query));
  }

  @Get('statements/teachers/:teacherId')
  @ApiZodResponse(200, teacherStatementSchema)
  teacherStatement(
    @Param('teacherId', { schema: id }) teacherId: string,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<TeacherStatement> {
    return this.statements.teacherStatement(teacherId, query);
  }

  @Get('statements/teachers/:teacherId/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="earnings-statement.csv"')
  @ApiProduces('text/csv')
  async teacherStatementCsv(
    @Param('teacherId', { schema: id }) teacherId: string,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<string> {
    return teacherStatementCsv(await this.statements.teacherStatement(teacherId, query));
  }

  @Get('credits')
  @ApiZodResponse(200, creditAccountSchema)
  credits(
    @Query({ schema: adminCreditListQuerySchema }) query: AdminCreditListQuery,
  ): Promise<CreditAccountView> {
    return this.creditAccounts.account(query.payerId, query);
  }
}

/** The payer's class credit and statement (PRD §20, §29). */
@ApiTags('invoices')
@ApiBearerAuth()
@Controller('me')
export class PayerAccountController {
  constructor(
    private readonly credits: CreditsService,
    private readonly statements: StatementsQueries,
  ) {}

  @Get('credits')
  @ApiZodResponse(200, creditAccountSchema)
  credit(
    @CurrentActor() actor: Actor,
    @Query({ schema: creditListQuerySchema }) query: CreditListQuery,
  ): Promise<CreditAccountView> {
    return this.credits.listMine(actor, query);
  }

  @Get('statement')
  @ApiZodResponse(200, payerStatementSchema)
  statement(
    @CurrentActor() actor: Actor,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<PayerStatement> {
    return this.statements.payerStatementMine(actor, query);
  }

  @Get('statement/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="statement.csv"')
  @ApiProduces('text/csv')
  async statementCsv(
    @CurrentActor() actor: Actor,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<string> {
    return payerStatementCsv(await this.statements.payerStatementMine(actor, query));
  }
}

/** PRD §20: the payer uses class credit on an unpaid invoice. */
@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoiceCreditController {
  constructor(private readonly credits: CreditsService) {}

  @Post(':id/apply-credit')
  @HttpCode(200)
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(200, z.object({ appliedMinor: z.int() }))
  apply(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) invoiceId: string,
  ): Promise<{ appliedMinor: number }> {
    return this.credits.apply(actor, invoiceId);
  }
}
