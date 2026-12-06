import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  Public,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { PaymentAccountsUseCases } from '../application/payment-accounts.use-cases.js';
import {
  type CreatePaymentAccountBody,
  createPaymentAccountSchema,
  paymentAccountSchema,
  type PaymentAccountView,
  type UpdatePaymentAccountBody,
  updatePaymentAccountSchema,
} from '../finance.contracts.js';

/** Where to send money: shown on the payment screen (ARCHITECTURE §5.5). */
@ApiTags('payments')
@Controller('payment-accounts')
export class PaymentAccountsController {
  constructor(private readonly accounts: PaymentAccountsUseCases) {}

  @Get()
  @Public()
  @ApiZodResponse(200, z.array(paymentAccountSchema))
  list(): Promise<PaymentAccountView[]> {
    return this.accounts.list(true);
  }
}

@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.CatalogManage)
@Controller('admin/payment-accounts')
export class AdminPaymentAccountsController {
  constructor(private readonly accounts: PaymentAccountsUseCases) {}

  @Get()
  @ApiZodResponse(200, z.array(paymentAccountSchema))
  list(): Promise<PaymentAccountView[]> {
    return this.accounts.list(false);
  }

  @Post()
  @ApiZodResponse(201, paymentAccountSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createPaymentAccountSchema }) body: CreatePaymentAccountBody,
  ): Promise<PaymentAccountView> {
    return this.accounts.create(actor, body);
  }

  @Patch(':id')
  @ApiZodResponse(200, paymentAccountSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: updatePaymentAccountSchema }) body: UpdatePaymentAccountBody,
  ): Promise<PaymentAccountView> {
    return this.accounts.update(actor, id, body);
  }
}
