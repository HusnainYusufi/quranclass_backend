import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { HolidaysUseCases } from '../application/holidays.use-cases.js';
import {
  type CreateHolidayBody,
  holidayCreatedSchema,
  type HolidayCreatedView,
  createHolidaySchema,
  type HolidayListQuery,
  holidayListQuerySchema,
  holidaySchema,
  type HolidayView,
} from '../scheduling.contracts.js';

@ApiTags('admin: holidays')
@ApiBearerAuth()
@RequirePermissions(Permission.CatalogManage)
@Controller('admin/holidays')
export class AdminHolidaysController {
  constructor(private readonly holidays: HolidaysUseCases) {}

  @Get()
  @ApiZodResponse(200, z.array(holidaySchema))
  list(@Query({ schema: holidayListQuerySchema }) query: HolidayListQuery): Promise<HolidayView[]> {
    return this.holidays.list(query);
  }

  /** Answers 409 holiday-conflicts-classes unless booked classes are acknowledged. */
  @Post()
  @ApiZodResponse(201, holidayCreatedSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createHolidaySchema }) body: CreateHolidayBody,
  ): Promise<HolidayCreatedView> {
    return this.holidays.create(actor, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) holidayId: string,
  ): Promise<void> {
    await this.holidays.remove(actor, holidayId);
  }
}
