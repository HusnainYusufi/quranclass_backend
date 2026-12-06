import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type Page, type PageQuery, pageQuerySchema } from '../../../common/http/pagination.js';
import { CommissionService } from '../application/commission.service.js';
import { CouponService } from '../application/coupon.service.js';
import {
  commissionOverviewSchema,
  type CommissionOverview,
  commissionRuleSchema,
  type CommissionRuleView,
  couponPageSchema,
  couponSchema,
  type CouponView,
  type CreateCommissionRuleBody,
  createCommissionRuleSchema,
  type CreateCouponBody,
  createCouponSchema,
  type UpdateCommissionRuleBody,
  updateCommissionRuleSchema,
  type UpdateCouponBody,
  updateCouponSchema,
} from '../finance.contracts.js';

const id = z.uuid();

@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.CouponsManage)
@Controller('admin/coupons')
export class AdminCouponsController {
  constructor(private readonly coupons: CouponService) {}

  @Get()
  @ApiZodResponse(200, couponPageSchema)
  list(@Query({ schema: pageQuerySchema }) query: PageQuery): Promise<Page<CouponView>> {
    return this.coupons.list(query.cursor, query.limit);
  }

  @Post()
  @ApiZodResponse(201, couponSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createCouponSchema }) body: CreateCouponBody,
  ): Promise<CouponView> {
    return this.coupons.create(actor, body);
  }

  /** Change limits or dates, or disable with `{ "active": false }`. */
  @Patch(':id')
  @ApiZodResponse(200, couponSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) couponId: string,
    @Body({ schema: updateCouponSchema }) body: UpdateCouponBody,
  ): Promise<CouponView> {
    return this.coupons.update(actor, couponId, body);
  }
}

/** Commission overrides on top of the global setting (ARCHITECTURE §5.6). */
@ApiTags('admin: finance')
@ApiBearerAuth()
@RequirePermissions(Permission.CatalogManage)
@Controller('admin/commission')
export class AdminCommissionController {
  constructor(private readonly commission: CommissionService) {}

  @Get()
  @ApiZodResponse(200, commissionOverviewSchema)
  overview(): Promise<CommissionOverview> {
    return this.commission.overview();
  }

  @Post('rules')
  @ApiZodResponse(201, commissionRuleSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createCommissionRuleSchema }) body: CreateCommissionRuleBody,
  ): Promise<CommissionRuleView> {
    return this.commission.create(actor, body);
  }

  @Patch('rules/:id')
  @ApiZodResponse(200, commissionRuleSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) ruleId: string,
    @Body({ schema: updateCommissionRuleSchema }) body: UpdateCommissionRuleBody,
  ): Promise<CommissionRuleView> {
    return this.commission.update(actor, ruleId, body);
  }
}
