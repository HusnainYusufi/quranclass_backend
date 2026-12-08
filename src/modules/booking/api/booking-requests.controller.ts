import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import type { Page } from '../../../common/http/pagination.js';
import { BookingQueries } from '../application/booking.queries.js';
import { CancellationUseCases } from '../application/cancellation.use-cases.js';
import { RequestUseCases } from '../application/request.use-cases.js';
import {
  bookingRequestPageSchema,
  bookingRequestSchema,
  type BookingRequestView,
  cancellationSchema,
  type CancellationView,
  type DeclineBody,
  declineSchema,
  type RequestListQuery,
  requestListQuerySchema,
} from '../booking.contracts.js';
import { type AcceptRequestBody, acceptRequestSchema } from '../schedule.contracts.js';

const id = { schema: z.uuid() };

/**
 * Booking requests (PRD §8). Registered before BookingsController so that
 * `/bookings/requests` is not read as a booking ID.
 */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings/requests')
export class BookingRequestsController {
  constructor(
    private readonly requests: RequestUseCases,
    private readonly queries: BookingQueries,
  ) {}

  /** Requests the caller sent, or sent for a learner they act for. */
  @Get()
  @ApiZodResponse(200, bookingRequestPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: requestListQuerySchema }) query: RequestListQuery,
  ): Promise<Page<BookingRequestView>> {
    return this.queries.myRequests(actor, query);
  }

  /** Requests sent to the calling Ustad. */
  @Get('incoming')
  @RequireRoles(Role.Ustad)
  @ApiZodResponse(200, bookingRequestPageSchema)
  incoming(
    @CurrentActor() actor: Actor,
    @Query({ schema: requestListQuerySchema }) query: RequestListQuery,
  ): Promise<Page<BookingRequestView>> {
    return this.queries.incomingRequests(actor, query);
  }

  @Get(':id')
  @ApiZodResponse(200, bookingRequestSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', id) requestId: string,
  ): Promise<BookingRequestView> {
    return this.queries.request(actor, requestId);
  }

  /** The Ustad accepts: booking, held classes, invoice and agreement in one step. */
  @Post(':id/accept')
  @HttpCode(200)
  @RequireRoles(Role.Ustad)
  @ApiZodResponse(200, bookingRequestSchema)
  accept(
    @CurrentActor() actor: Actor,
    @Param('id', id) requestId: string,
    @CurrentClient() client: ClientMeta,
    @Body({ schema: acceptRequestSchema }) body: AcceptRequestBody,
  ): Promise<BookingRequestView> {
    return this.requests.accept(actor, requestId, client, body.agreementVersion);
  }

  @Post(':id/decline')
  @HttpCode(200)
  @RequireRoles(Role.Ustad)
  @ApiZodResponse(200, bookingRequestSchema)
  decline(
    @CurrentActor() actor: Actor,
    @Param('id', id) requestId: string,
    @Body({ schema: declineSchema }) body: DeclineBody,
  ): Promise<BookingRequestView> {
    return this.requests.decline(actor, requestId, body);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiZodResponse(200, bookingRequestSchema)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', id) requestId: string,
  ): Promise<BookingRequestView> {
    return this.requests.withdraw(actor, requestId);
  }
}

/** The requester takes back a pending cancellation request. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings/cancellations')
export class BookingCancellationsController {
  constructor(private readonly cancellations: CancellationUseCases) {}

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiZodResponse(200, cancellationSchema)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', id) cancellationId: string,
  ): Promise<CancellationView> {
    return this.cancellations.withdraw(actor, cancellationId);
  }
}
