import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { PayoutAccountUseCases } from '../application/payout-accounts.use-cases.js';
import {
  type AddPayoutAccountBody,
  addPayoutAccountSchema,
  ownPayoutAccountListSchema,
  ownPayoutAccountSchema,
  type OwnPayoutAccountView,
} from '../teachers.contracts.js';

const id = z.uuid();

/** Where the Ustad's earnings are paid (PRD §9). Withdrawals pick one of these ids. */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/payout-accounts')
export class OwnPayoutAccountsController {
  constructor(private readonly accounts: PayoutAccountUseCases) {}

  @Get()
  @ApiZodResponse(200, ownPayoutAccountListSchema)
  list(@CurrentActor() actor: Actor): Promise<{ items: OwnPayoutAccountView[] }> {
    return this.accounts.list(actor);
  }

  @Post()
  @ApiZodResponse(201, ownPayoutAccountSchema)
  add(
    @CurrentActor() actor: Actor,
    @Body({ schema: addPayoutAccountSchema }) body: AddPayoutAccountBody,
  ): Promise<OwnPayoutAccountView> {
    return this.accounts.add(actor, body);
  }

  @Post(':id/default')
  @HttpCode(200)
  @ApiZodResponse(200, ownPayoutAccountSchema)
  makeDefault(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) accountId: string,
  ): Promise<OwnPayoutAccountView> {
    return this.accounts.makeDefault(actor, accountId);
  }
}
