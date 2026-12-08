import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor, Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type Page, type PageQuery, pageQuerySchema } from '../../../common/http/pagination.js';
import { ReviewsUseCases } from '../application/reviews.use-cases.js';
import {
  type CreateReviewBody,
  createReviewSchema,
  ownReviewSchema,
  type OwnReviewView,
  publicReviewPageSchema,
  type PublicReviewView,
  reviewSummarySchema,
  type ReviewSummaryView,
  type UpdateReviewBody,
  updateReviewSchema,
} from '../reviews.contracts.js';

const id = z.uuid();

/** Reviews of Ustads (PRD §21). Answers 404 "reviews-disabled" while the feature flag is off. */
@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsUseCases) {}

  @Post('bookings/:id/review')
  @ApiBearerAuth()
  @ApiZodResponse(201, ownReviewSchema)
  create(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) bookingId: string,
    @Body({ schema: createReviewSchema }) body: CreateReviewBody,
  ): Promise<OwnReviewView> {
    return this.reviews.create(actor, bookingId, body);
  }

  @Get('bookings/:id/review')
  @ApiBearerAuth()
  @ApiZodResponse(200, ownReviewSchema)
  getOwn(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) bookingId: string,
  ): Promise<OwnReviewView> {
    return this.reviews.getOwn(actor, bookingId);
  }

  @Patch('bookings/:id/review')
  @ApiBearerAuth()
  @ApiZodResponse(200, ownReviewSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) bookingId: string,
    @Body({ schema: updateReviewSchema }) body: UpdateReviewBody,
  ): Promise<OwnReviewView> {
    return this.reviews.update(actor, bookingId, body);
  }

  @Get('teachers/:id/reviews/summary')
  @Public()
  @ApiZodResponse(200, reviewSummarySchema)
  summary(@Param('id', { schema: id }) teacherId: string): Promise<ReviewSummaryView> {
    return this.reviews.summary(teacherId);
  }

  @Get('teachers/:id/reviews')
  @Public()
  @ApiZodResponse(200, publicReviewPageSchema)
  listForTeacher(
    @Param('id', { schema: id }) teacherId: string,
    @Query({ schema: pageQuerySchema }) query: PageQuery,
  ): Promise<Page<PublicReviewView>> {
    return this.reviews.listForTeacher(teacherId, query);
  }
}
