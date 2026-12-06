import { Controller, Get, Param, Query } from '@nestjs/common';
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
import { InvoiceService } from '../application/invoice.service.js';
import {
  type AdminInvoiceListQuery,
  adminInvoiceListQuerySchema,
  invoiceDetailSchema,
  type InvoiceDetailView,
  type InvoiceListQuery,
  invoiceListQuerySchema,
  invoicePageSchema,
  type InvoiceView,
} from '../finance.contracts.js';

/** The payer's invoices (PRD §9). Parents pay for their children. */
@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoiceService) {}

  @Get()
  @ApiZodResponse(200, invoicePageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: invoiceListQuerySchema }) query: InvoiceListQuery,
  ): Promise<Page<InvoiceView>> {
    return this.invoices.listMine(actor, query);
  }

  @Get(':id')
  @ApiZodResponse(200, invoiceDetailSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<InvoiceDetailView> {
    return this.invoices.getForActor(actor, id);
  }
}

@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.PaymentsVerify)
@Controller('admin/invoices')
export class AdminInvoicesController {
  constructor(private readonly invoices: InvoiceService) {}

  @Get()
  @ApiZodResponse(200, invoicePageSchema)
  list(
    @Query({ schema: adminInvoiceListQuerySchema }) query: AdminInvoiceListQuery,
  ): Promise<Page<InvoiceView>> {
    return this.invoices.listAdmin(query);
  }

  @Get(':id')
  @ApiZodResponse(200, invoiceDetailSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<InvoiceDetailView> {
    return this.invoices.getForActor(actor, id);
  }
}
