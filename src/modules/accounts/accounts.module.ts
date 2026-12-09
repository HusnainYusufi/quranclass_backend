import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { StudentsModule } from '../students/index.js';
import { AdminAccountsController } from './api/admin-accounts.controller.js';
import { MeAccountController } from './api/me-account.controller.js';
import { AccountsUseCases } from './application/accounts.use-cases.js';

/** Account closure and support actions on customer accounts. */
@Module({
  imports: [AuditModule, IdentityModule, StudentsModule],
  controllers: [MeAccountController, AdminAccountsController],
  providers: [AccountsUseCases],
})
export class AccountsModule {}
