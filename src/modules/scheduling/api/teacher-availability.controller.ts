import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { FreeSlotsQueryService } from '../application/free-slots.query.js';
import { HolidaysUseCases } from '../application/holidays.use-cases.js';
import {
  type FreeSlotsQuery,
  freeSlotsQuerySchema,
  freeSlotsSchema,
  type FreeSlotsView,
  type HolidayListQuery,
  holidayListQuerySchema,
  holidaySchema,
  type HolidayView,
} from '../scheduling.contracts.js';

/** PRD §27: GET /api/v1/teachers/:id/availability. */
@ApiTags('teachers')
@Public()
@Controller('teachers')
export class TeacherAvailabilityController {
  constructor(private readonly slots: FreeSlotsQueryService) {}

  @Get(':id/availability')
  @ApiZodResponse(200, freeSlotsSchema)
  availability(
    @Param('id', { schema: z.uuid() }) teacherId: string,
    @Query({ schema: freeSlotsQuerySchema }) query: FreeSlotsQuery,
  ): Promise<FreeSlotsView> {
    return this.slots.freeSlots(teacherId, query);
  }
}

/** Upcoming platform holidays, for calendars. */
@ApiTags('holidays')
@Public()
@Controller('holidays')
export class PublicHolidaysController {
  constructor(private readonly holidays: HolidaysUseCases) {}

  @Get()
  @ApiZodResponse(200, z.array(holidaySchema))
  list(@Query({ schema: holidayListQuerySchema }) query: HolidayListQuery): Promise<HolidayView[]> {
    return this.holidays.list(query);
  }
}
