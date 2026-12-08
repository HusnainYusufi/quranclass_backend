import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import {
  type CloseAccountBody,
  closeAccountSchema,
  type ClosureCheckView,
  closureCheckSchema,
} from '../accounts.contracts.js';
import { AccountsUseCases } from '../application/accounts.use-cases.js';

/** Closing one's own account from Settings (PRD §5, §28). */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/account')
export class MeAccountController {
  constructor(private readonly accounts: AccountsUseCases) {}

  /** Whether the account can close now, and which children close with it. */
  @Get('closure')
  @ApiZodResponse(200, closureCheckSchema)
  closureCheck(@CurrentActor() actor: Actor): Promise<ClosureCheckView> {
    return this.accounts.closureCheck(actor);
  }

  /** Closes the account at once and signs out everywhere. */
  @Post('closure')
  @HttpCode(204)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  close(
    @CurrentActor() actor: Actor,
    @Body({ schema: closeAccountSchema }) body: CloseAccountBody,
  ): Promise<void> {
    return this.accounts.close(actor, body);
  }
}
