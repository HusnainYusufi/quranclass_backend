import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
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
import { BookingQueries } from '../application/booking.queries.js';
import { CancellationUseCases } from '../application/cancellation.use-cases.js';
import {
  type AdminBookingListQuery,
  adminBookingListQuerySchema,
  type AdminRequestListQuery,
  adminRequestListQuerySchema,
  type ApproveCancellationBody,
  approveCancellationSchema,
  bookingDetailSchema,
  type BookingDetailView,
  bookingPageSchema,
  bookingRequestPageSchema,
  type BookingRequestView,
  type BookingSummaryView,
  type CancellationListQuery,
  cancellationListQuerySchema,
  cancellationPageSchema,
  type CancellationPreview,
  cancellationPreviewSchema,
  cancellationSchema,
  type CancellationView,
  type RejectCancellationBody,
  rejectCancellationSchema,
} from '../booking.contracts.js';

const id = { schema: z.uuid() };

/** Staff view of bookings and requests. */
@ApiTags('admin: bookings')
@ApiBearerAuth()
@RequirePermissions(Permission.BookingsManage)
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(private readonly queries: BookingQueries) {}

  @Get()
  @ApiZodResponse(200, bookingPageSchema)
  list(
    @Query({ schema: adminBookingListQuerySchema }) query: AdminBookingListQuery,
  ): Promise<Page<BookingSummaryView>> {
    return this.queries.adminBookings(query);
  }

  @Get('requests')
  @ApiZodResponse(200, bookingRequestPageSchema)
  requests(
    @Query({ schema: adminRequestListQuerySchema }) query: AdminRequestListQuery,
  ): Promise<Page<BookingRequestView>> {
    return this.queries.adminRequests(query);
  }

  @Get(':id')
  @ApiZodResponse(200, bookingDetailSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
  ): Promise<BookingDetailView> {
    return this.queries.detail(actor, bookingId);
  }
}

/** Staff decide cancellation requests and refunds (PRD §20). */
@ApiTags('admin: bookings')
@ApiBearerAuth()
@RequirePermissions(Permission.BookingsManage)
@Controller('admin/cancellations')
export class AdminCancellationsController {
  constructor(private readonly cancellations: CancellationUseCases) {}

  /** Oldest first. */
  @Get()
  @ApiZodResponse(200, cancellationPageSchema)
  list(
    @Query({ schema: cancellationListQuerySchema }) query: CancellationListQuery,
  ): Promise<Page<CancellationView>> {
    return this.cancellations.list(query);
  }

  /** The request with the refund the policy gives if approved now. */
  @Get(':id')
  @ApiZodResponse(200, cancellationPreviewSchema)
  preview(@Param('id', id) cancellationId: string): Promise<CancellationPreview> {
    return this.cancellations.preview(cancellationId);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiZodResponse(200, cancellationSchema)
  approve(
    @CurrentActor() actor: Actor,
    @Param('id', id) cancellationId: string,
    @Body({ schema: approveCancellationSchema }) body: ApproveCancellationBody,
  ): Promise<CancellationView> {
    return this.cancellations.approve(actor, cancellationId, body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodResponse(200, cancellationSchema)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id', id) cancellationId: string,
    @Body({ schema: rejectCancellationSchema }) body: RejectCancellationBody,
  ): Promise<CancellationView> {
    return this.cancellations.reject(actor, cancellationId, body);
  }
}
