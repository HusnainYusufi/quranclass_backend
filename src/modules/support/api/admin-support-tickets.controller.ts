import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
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
import { StaffTicketsUseCases } from '../application/staff-tickets.use-cases.js';
import { ATTACHMENT_URL_TTL_SECONDS } from '../application/tickets.service.js';
import {
  type BulkTicketsBody,
  type BulkTicketsResultView,
  bulkTicketsResultSchema,
  bulkTicketsSchema,
  type ComplaintOutcomeBody,
  complaintOutcomeSchema,
  type DownloadUrlView,
  downloadUrlSchema,
  type StaffMessageBody,
  staffMessageSchema,
  staffTicketDetailSchema,
  type StaffTicketDetailView,
  type StaffTicketsQuery,
  staffTicketsQuerySchema,
  staffTicketSummaryPageSchema,
  type StaffTicketSummaryView,
  type UpdateTicketBody,
  updateTicketSchema,
} from '../support.contracts.js';

const id = z.uuid();

/** Support desk (PRD §22). Child-safety tickets also need support.safeguarding. */
@ApiTags('admin: support')
@ApiBearerAuth()
@RequirePermissions(Permission.SupportHandle)
@Controller('admin/support/tickets')
export class AdminSupportTicketsController {
  constructor(private readonly tickets: StaffTicketsUseCases) {}

  @Get()
  @ApiZodResponse(200, staffTicketSummaryPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: staffTicketsQuerySchema }) query: StaffTicketsQuery,
  ): Promise<Page<StaffTicketSummaryView>> {
    return this.tickets.list(actor, query);
  }

  @Get(':id')
  @ApiZodResponse(200, staffTicketDetailSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ticketId: string,
  ): Promise<StaffTicketDetailView> {
    return this.tickets.get(actor, ticketId);
  }

  /** A reply to the requester, or an internal note with `internal: true`. */
  @Post(':id/messages')
  @ApiZodResponse(201, staffTicketDetailSchema)
  message(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ticketId: string,
    @Body({ schema: staffMessageSchema }) body: StaffMessageBody,
  ): Promise<StaffTicketDetailView> {
    return this.tickets.message(actor, ticketId, body);
  }

  /** Resolve, close or take several tickets; one result per ticket. */
  @Post('bulk')
  @HttpCode(200)
  @ApiZodResponse(200, bulkTicketsResultSchema)
  bulk(
    @CurrentActor() actor: Actor,
    @Body({ schema: bulkTicketsSchema }) body: BulkTicketsBody,
  ): Promise<BulkTicketsResultView> {
    return this.tickets.bulk(actor, body);
  }

  /** Status, priority and assignee. */
  @Patch(':id')
  @ApiZodResponse(200, staffTicketDetailSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ticketId: string,
    @Body({ schema: updateTicketSchema }) body: UpdateTicketBody,
  ): Promise<StaffTicketDetailView> {
    return this.tickets.update(actor, ticketId, body);
  }

  @Get(':id/attachments/:fileId')
  @ApiZodResponse(200, downloadUrlSchema)
  async attachment(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ticketId: string,
    @Param('fileId', { schema: id }) fileId: string,
  ): Promise<DownloadUrlView> {
    const url = await this.tickets.attachmentUrl(actor, ticketId, fileId);
    return { url, expiresInSeconds: ATTACHMENT_URL_TTL_SECONDS };
  }

  @Post(':id/complaint-outcome')
  @HttpCode(200)
  @ApiZodResponse(200, staffTicketDetailSchema)
  setComplaintOutcome(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ticketId: string,
    @Body({ schema: complaintOutcomeSchema }) body: ComplaintOutcomeBody,
  ): Promise<StaffTicketDetailView> {
    return this.tickets.setComplaintOutcome(actor, ticketId, body);
  }
}
