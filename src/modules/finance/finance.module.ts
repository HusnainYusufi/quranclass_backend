import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StorageModule } from '../storage/index.js';
import { TeachersModule } from '../teachers/index.js';
import {
  AdminCommissionController,
  AdminCouponsController,
} from './api/admin-pricing.controller.js';
import {
  AdminLedgerController,
  AdminPayoutsController,
  AdminRefundsController,
} from './api/admin-settlements.controller.js';
import { EarningsController, WithdrawalsController } from './api/earnings.controller.js';
import { AdminInvoicesController, InvoicesController } from './api/invoices.controller.js';
import {
  AdminPaymentAccountsController,
  PaymentAccountsController,
} from './api/payment-accounts.controller.js';
import { AdminPaymentsController, PaymentsController } from './api/payments.controller.js';
import { CommissionService } from './application/commission.service.js';
import { CouponService } from './application/coupon.service.js';
import { EarningsService } from './application/earnings.service.js';
import { FinanceJobs } from './application/finance.jobs.js';
import { InvoiceService } from './application/invoice.service.js';
import { LedgerQueries } from './application/ledger.queries.js';
import { PaymentAccountsUseCases } from './application/payment-accounts.use-cases.js';
import { PaymentsUseCases } from './application/payments.use-cases.js';
import { PayoutsUseCases } from './application/payouts.use-cases.js';
import { RefundsUseCases } from './application/refunds.use-cases.js';
import { FinanceFacade } from './finance.facade.js';
import { LedgerWriter } from './infrastructure/ledger.writer.js';

/** Invoices, payments, ledger, commission, earnings, payouts, coupons, refunds (PRD §9, §20). */
@Module({
  imports: [TeachersModule, IdentityModule, SettingsModule, AuditModule, StorageModule],
  controllers: [
    PaymentAccountsController,
    AdminPaymentAccountsController,
    InvoicesController,
    AdminInvoicesController,
    PaymentsController,
    AdminPaymentsController,
    AdminCouponsController,
    AdminCommissionController,
    EarningsController,
    WithdrawalsController,
    AdminPayoutsController,
    AdminRefundsController,
    AdminLedgerController,
  ],
  providers: [
    LedgerWriter,
    CouponService,
    InvoiceService,
    PaymentsUseCases,
    CommissionService,
    EarningsService,
    PayoutsUseCases,
    RefundsUseCases,
    LedgerQueries,
    PaymentAccountsUseCases,
    FinanceJobs,
    FinanceFacade,
  ],
  exports: [FinanceFacade],
})
export class FinanceModule {}
