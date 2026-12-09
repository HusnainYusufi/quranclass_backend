import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { InsightsQueries } from '../application/insights.queries.js';
import { ReportsQueries } from '../application/reports.queries.js';
import { type OverviewWithKpis, overviewWithKpisSchema } from '../insights.contracts.js';
import {
  type ClassesReport,
  classesReportSchema,
  type FinanceReport,
  financeReportSchema,
  type OverviewQuery,
  overviewQuerySchema,
  type RangeQuery,
  rangeQuerySchema,
  type TeachersReport,
  type TeachersReportQuery,
  teachersReportQuerySchema,
  teachersReportSchema,
} from '../reporting.contracts.js';

/**
 * Admin dashboards (PRD §25). Dates are calendar days in `tz`
 * (default Asia/Karachi); amounts are integer minor units per currency.
 */
@ApiTags('admin: reports')
@ApiBearerAuth()
@RequirePermissions(Permission.ReportsRead)
@Controller('admin/reports')
export class AdminReportsController {
  constructor(
    private readonly reports: ReportsQueries,
    private readonly insights: InsightsQueries,
  ) {}

  @Get('overview')
  @ApiZodResponse(200, overviewWithKpisSchema)
  async overview(
    @Query({ schema: overviewQuerySchema }) query: OverviewQuery,
  ): Promise<OverviewWithKpis> {
    const [overview, kpis] = await Promise.all([
      this.reports.overview(query.tz),
      this.insights.snapshot((tx) => this.insights.kpis(tx)),
    ]);
    return { ...overview, kpis };
  }

  @Get('finance')
  @ApiZodResponse(200, financeReportSchema)
  finance(@Query({ schema: rangeQuerySchema }) query: RangeQuery): Promise<FinanceReport> {
    return this.reports.finance(query);
  }

  @Get('classes')
  @ApiZodResponse(200, classesReportSchema)
  classes(@Query({ schema: rangeQuerySchema }) query: RangeQuery): Promise<ClassesReport> {
    return this.reports.classes(query);
  }

  @Get('teachers')
  @ApiZodResponse(200, teachersReportSchema)
  teachers(
    @Query({ schema: teachersReportQuerySchema }) query: TeachersReportQuery,
  ): Promise<TeachersReport> {
    return this.reports.teachers(query);
  }
}
