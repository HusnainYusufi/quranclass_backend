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
import { ReviewsUseCases } from '../application/reviews.use-cases.js';
import {
  adminReviewPageSchema,
  type AdminReviewQuery,
  adminReviewQuerySchema,
  adminReviewSchema,
  type AdminReviewView,
  type ModerateReviewBody,
  moderateReviewSchema,
} from '../reviews.contracts.js';

const id = z.uuid();

/** Review moderation (PRD §21). Works while the feature flag is off, for existing reviews. */
@ApiTags('admin: reviews')
@ApiBearerAuth()
@RequirePermissions(Permission.ReviewsModerate)
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsUseCases) {}

  @Get()
  @ApiZodResponse(200, adminReviewPageSchema)
  list(
    @Query({ schema: adminReviewQuerySchema }) query: AdminReviewQuery,
  ): Promise<Page<AdminReviewView>> {
    return this.reviews.listForAdmin(query);
  }

  @Post(':id/hide')
  @HttpCode(200)
  @ApiZodResponse(200, adminReviewSchema)
  hide(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) reviewId: string,
    @Body({ schema: moderateReviewSchema }) body: ModerateReviewBody,
  ): Promise<AdminReviewView> {
    return this.reviews.moderate(actor, reviewId, 'HIDDEN', body.reason);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @ApiZodResponse(200, adminReviewSchema)
  restore(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) reviewId: string,
    @Body({ schema: moderateReviewSchema }) body: ModerateReviewBody,
  ): Promise<AdminReviewView> {
    return this.reviews.moderate(actor, reviewId, 'PUBLISHED', body.reason);
  }
}
