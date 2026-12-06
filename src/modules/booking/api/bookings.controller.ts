import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import type { Page } from '../../../common/http/pagination.js';
import { AgreementUseCases } from '../application/agreement.use-cases.js';
import { BookingQueries } from '../application/booking.queries.js';
import { CancellationUseCases } from '../application/cancellation.use-cases.js';
import { PricingService } from '../application/pricing.service.js';
import { RequestUseCases } from '../application/request.use-cases.js';
import {
  agreementSchema,
  type AgreementView,
  type AutoRenewBody,
  autoRenewSchema,
  bookingDetailSchema,
  type BookingDetailView,
  type BookingListQuery,
  bookingListQuerySchema,
  bookingPageSchema,
  bookingRequestSchema,
  type BookingRequestView,
  type BookingSummaryView,
  type CancelRequestBody,
  cancelRequestSchema,
  cancellationSchema,
  type CancellationView,
  type CreateBookingBody,
  createBookingSchema,
  type QuoteQuery,
  quoteQuerySchema,
  quoteSchema,
  type QuoteView,
} from '../booking.contracts.js';

const id = { schema: z.uuid() };

/** Bookings for learners, payers and Ustads (PRD §8, §20). */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(
    private readonly pricing: PricingService,
    private readonly requests: RequestUseCases,
    private readonly queries: BookingQueries,
    private readonly agreements: AgreementUseCases,
    private readonly cancellations: CancellationUseCases,
  ) {}

  /** Price of a package with an Ustad, with an optional coupon check. */
  @Get('quote')
  @RequireRoles(Role.Student, Role.Parent)
  @ApiZodResponse(200, quoteSchema)
  quote(
    @CurrentActor() actor: Actor,
    @Query({ schema: quoteQuerySchema }) query: QuoteQuery,
  ): Promise<QuoteView> {
    return this.pricing.quote(actor, query);
  }

  /** Sends a booking request to the Ustad. */
  @Post()
  @Idempotent()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @RequireRoles(Role.Student, Role.Parent)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, bookingRequestSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createBookingSchema }) body: CreateBookingBody,
  ): Promise<BookingRequestView> {
    return this.requests.create(actor, body);
  }

  @Get()
  @ApiZodResponse(200, bookingPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: bookingListQuerySchema }) query: BookingListQuery,
  ): Promise<Page<BookingSummaryView>> {
    return this.queries.myBookings(actor, query);
  }

  @Get(':id')
  @ApiZodResponse(200, bookingDetailSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
  ): Promise<BookingDetailView> {
    return this.queries.detail(actor, bookingId);
  }

  @Get(':id/agreement')
  @ApiZodResponse(200, agreementSchema)
  agreement(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
  ): Promise<AgreementView> {
    return this.agreements.get(actor, bookingId);
  }

  /** The payer accepts the agreement; IP and user agent are recorded. */
  @Post(':id/agreement/accept')
  @HttpCode(200)
  @ApiZodResponse(200, agreementSchema)
  acceptAgreement(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
    @CurrentClient() client: ClientMeta,
  ): Promise<AgreementView> {
    return this.agreements.accept(actor, bookingId, client);
  }

  @Post(':id/auto-renew')
  @HttpCode(200)
  @ApiZodResponse(200, bookingDetailSchema)
  autoRenew(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
    @Body({ schema: autoRenewSchema }) body: AutoRenewBody,
  ): Promise<BookingDetailView> {
    return this.agreements.setAutoRenew(actor, bookingId, body);
  }

  /** Asks to cancel (PRD §20). Unpaid bookings are cancelled at once. */
  @Post(':id/cancel-request')
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, cancellationSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
    @Body({ schema: cancelRequestSchema }) body: CancelRequestBody,
  ): Promise<CancellationView> {
    return this.cancellations.request(actor, bookingId, body);
  }
}
