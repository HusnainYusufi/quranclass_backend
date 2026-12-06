import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { RequesterTicketsUseCases } from '../application/requester-tickets.use-cases.js';
import { ATTACHMENT_URL_TTL_SECONDS } from '../application/tickets.service.js';
import {
  type CreateTicketBody,
  createTicketSchema,
  type DownloadUrlView,
  downloadUrlSchema,
  type MyTicketsQuery,
  myTicketsQuerySchema,
  type ReplyBody,
  replySchema,
  ticketDetailSchema,
  type TicketDetailView,
  ticketSummaryPageSchema,
  type TicketSummaryView,
} from '../support.contracts.js';

const id = z.uuid();

/** Support tickets for any logged-in user (PRD §22, §27: POST /api/v1/support/tickets). */
@ApiTags('support')
@ApiBearerAuth()
@Controller('support/tickets')
export class SupportTicketsController {
  constructor(private readonly tickets: RequesterTicketsUseCases) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiZodResponse(201, ticketDetailSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createTicketSchema }) body: CreateTicketBody,
  ): Promise<TicketDetailView> {
    return this.tickets.create(actor, body);
  }

  @Get()
  @ApiZodResponse(200, ticketSummaryPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: myTicketsQuerySchema }) query: MyTicketsQuery,
  ): Promise<Page<TicketSummaryView>> {
    return this.tickets.list(actor, query);
  }

  @Get(':id')
  @ApiZodResponse(200, ticketDetailSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ticketId: string,
  ): Promise<TicketDetailView> {
    return this.tickets.get(actor, ticketId);
  }

  @Post(':id/messages')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiZodResponse(201, ticketDetailSchema)
  reply(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ticketId: string,
    @Body({ schema: replySchema }) body: ReplyBody,
  ): Promise<TicketDetailView> {
    return this.tickets.reply(actor, ticketId, body);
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
}
