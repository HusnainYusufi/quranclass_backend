import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import {
  type AdminUserDetailView,
  adminUserDetailSchema,
  type ConsentOverview,
  consentOverviewSchema,
} from '../../identity/index.js';
import type { FamilyView } from '../../students/index.js';
import {
  type AccountStatusActionBody,
  accountStatusActionSchema,
  type AdminUpdateUserBody,
  adminUpdateUserSchema,
  type ClosureCheckView,
  closureCheckSchema,
  familyViewSchema,
} from '../accounts.contracts.js';
import { AccountsUseCases } from '../application/accounts.use-cases.js';

const userId = z.uuid();

/**
 * Support actions on student, parent and child accounts (PRD §20). Staff
 * accounts are managed under Staff, Ustads through the Ustad lifecycle.
 */
@ApiTags('admin: accounts')
@ApiBearerAuth()
@Controller('admin/users')
export class AdminAccountsController {
  constructor(private readonly accounts: AccountsUseCases) {}

  @Patch(':id')
  @RequirePermissions(Permission.StudentsManage)
  @ApiZodResponse(200, adminUserDetailSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: userId }) id: string,
    @Body({ schema: adminUpdateUserSchema }) body: AdminUpdateUserBody,
  ): Promise<AdminUserDetailView> {
    return this.accounts.update(actor, id, body);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @RequirePermissions(Permission.StudentsManage)
  @ApiZodResponse(200, adminUserDetailSchema)
  suspend(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: userId }) id: string,
    @Body({ schema: accountStatusActionSchema }) body: AccountStatusActionBody,
  ): Promise<AdminUserDetailView> {
    return this.accounts.suspend(actor, id, body);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequirePermissions(Permission.StudentsManage)
  @ApiZodResponse(200, adminUserDetailSchema)
  reactivate(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: userId }) id: string,
    @Body({ schema: accountStatusActionSchema }) body: AccountStatusActionBody,
  ): Promise<AdminUserDetailView> {
    return this.accounts.reactivate(actor, id, body);
  }

  /** Closes the account for good: same rules as closing it from Settings. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermissions(Permission.StudentsManage)
  @ApiZodResponse(200, adminUserDetailSchema)
  deactivate(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: userId }) id: string,
    @Body({ schema: accountStatusActionSchema }) body: AccountStatusActionBody,
  ): Promise<AdminUserDetailView> {
    return this.accounts.deactivate(actor, id, body);
  }

  @Get(':id/closure')
  @RequirePermissions(Permission.StudentsManage)
  @ApiZodResponse(200, closureCheckSchema)
  closureCheck(@Param('id', { schema: userId }) id: string): Promise<ClosureCheckView> {
    return this.accounts.adminClosureCheck(id);
  }

  /** Whom the person guards, who guards them, and their guardian confirmation history. */
  @Get(':id/family')
  @RequirePermissions(Permission.StudentsRead)
  @ApiZodResponse(200, familyViewSchema)
  family(@Param('id', { schema: userId }) id: string): Promise<FamilyView> {
    return this.accounts.family(id);
  }

  @Get(':id/consents')
  @RequirePermissions(Permission.StudentsRead)
  @ApiZodResponse(200, consentOverviewSchema)
  consents(@Param('id', { schema: userId }) id: string): Promise<ConsentOverview> {
    return this.accounts.consentsOf(id);
  }
}
