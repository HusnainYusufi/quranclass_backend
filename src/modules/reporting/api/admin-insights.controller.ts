import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { AuditFacade } from '../../audit/index.js';
import { InsightsQueries } from '../application/insights.queries.js';
import { reportCsv } from '../application/report-csv.js';
import { ReportsQueries } from '../application/reports.queries.js';
import {
  type AcquisitionReport,
  acquisitionReportSchema,
  type BookingsReport,
  bookingsReportSchema,
  type ReportFilters,
  reportFiltersSchema,
  type RetentionReport,
  retentionReportSchema,
  type ReviewsReport,
  reviewsReportSchema,
  type StudentsReport,
  type StudentsReportQuery,
  studentsReportQuerySchema,
  studentsReportSchema,
  type SupportReport,
  supportReportSchema,
  type UtilizationReport,
  utilizationReportSchema,
} from '../insights.contracts.js';
import {
  type RangeQuery,
  rangeQuerySchema,
  type TeachersReportQuery,
  teachersReportQuerySchema,
} from '../reporting.contracts.js';

/** Rows a paginated report export walks before stopping. */
const EXPORT_MAX_ROWS = 10_000;
const CSV = 'text/csv; charset=utf-8';

/**
 * The remaining admin reports of PRD §31 (acquisition, funnel, retention,
 * utilization, support, reviews, learner performance) and CSV for every
 * report. Filters: date range and, where they apply, Ustad, learner, course,
 * country and package.
 */
@ApiTags('admin: reports')
@ApiBearerAuth()
@RequirePermissions(Permission.ReportsRead)
@Controller('admin/reports')
export class AdminInsightsController {
  constructor(
    private readonly insights: InsightsQueries,
    private readonly reports: ReportsQueries,
    private readonly audit: AuditFacade,
  ) {}

  @Get('acquisition')
  @ApiZodResponse(200, acquisitionReportSchema)
  acquisition(
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ): Promise<AcquisitionReport> {
    return this.insights.acquisition(q);
  }

  @Get('bookings')
  @ApiZodResponse(200, bookingsReportSchema)
  bookings(@Query({ schema: reportFiltersSchema }) q: ReportFilters): Promise<BookingsReport> {
    return this.insights.bookings(q);
  }

  @Get('retention')
  @ApiZodResponse(200, retentionReportSchema)
  retention(@Query({ schema: reportFiltersSchema }) q: ReportFilters): Promise<RetentionReport> {
    return this.insights.retention(q);
  }

  @Get('utilization')
  @ApiZodResponse(200, utilizationReportSchema)
  utilization(
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ): Promise<UtilizationReport> {
    return this.insights.utilization(q);
  }

  @Get('support')
  @ApiZodResponse(200, supportReportSchema)
  support(@Query({ schema: reportFiltersSchema }) q: ReportFilters): Promise<SupportReport> {
    return this.insights.support(q);
  }

  @Get('reviews')
  @ApiZodResponse(200, reviewsReportSchema)
  reviews(@Query({ schema: reportFiltersSchema }) q: ReportFilters): Promise<ReviewsReport> {
    return this.insights.reviews(q);
  }

  @Get('students')
  @ApiZodResponse(200, studentsReportSchema)
  students(
    @Query({ schema: studentsReportQuerySchema }) q: StudentsReportQuery,
  ): Promise<StudentsReport> {
    return this.insights.students(q);
  }

  @Get('acquisition/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="acquisition.csv"')
  @ApiProduces('text/csv')
  async acquisitionCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ) {
    return this.logged(
      a,
      'acquisition',
      q,
      reportCsv.acquisition(await this.insights.acquisition(q)),
    );
  }

  @Get('bookings/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="bookings-funnel.csv"')
  @ApiProduces('text/csv')
  async bookingsCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ) {
    return this.logged(a, 'bookings', q, reportCsv.bookings(await this.insights.bookings(q)));
  }

  @Get('retention/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="retention.csv"')
  @ApiProduces('text/csv')
  async retentionCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ) {
    return this.logged(a, 'retention', q, reportCsv.retention(await this.insights.retention(q)));
  }

  @Get('utilization/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="utilization.csv"')
  @ApiProduces('text/csv')
  async utilizationCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ) {
    return this.logged(
      a,
      'utilization',
      q,
      reportCsv.utilization(await this.insights.utilization(q)),
    );
  }

  @Get('support/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="support.csv"')
  @ApiProduces('text/csv')
  async supportCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ) {
    return this.logged(a, 'support', q, reportCsv.support(await this.insights.support(q)));
  }

  @Get('reviews/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="reviews.csv"')
  @ApiProduces('text/csv')
  async reviewsCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: reportFiltersSchema }) q: ReportFilters,
  ) {
    return this.logged(a, 'reviews', q, reportCsv.reviews(await this.insights.reviews(q)));
  }

  @Get('students/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="learners-performance.csv"')
  @ApiProduces('text/csv')
  async studentsCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: studentsReportQuerySchema }) q: StudentsReportQuery,
  ) {
    const first = await this.insights.students({ ...q, cursor: undefined });
    const items = [...first.items];
    let cursor = first.nextCursor;
    while (cursor && items.length < EXPORT_MAX_ROWS) {
      const page = await this.insights.students({ ...q, cursor });
      items.push(...page.items);
      cursor = page.nextCursor;
    }
    return this.logged(a, 'students', q, reportCsv.students({ ...first, items, nextCursor: null }));
  }

  @Get('finance/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="finance.csv"')
  @ApiProduces('text/csv')
  async financeCsv(@CurrentActor() a: Actor, @Query({ schema: rangeQuerySchema }) q: RangeQuery) {
    return this.logged(a, 'finance', q, reportCsv.finance(await this.reports.finance(q)));
  }

  @Get('classes/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="classes.csv"')
  @ApiProduces('text/csv')
  async classesCsv(@CurrentActor() a: Actor, @Query({ schema: rangeQuerySchema }) q: RangeQuery) {
    return this.logged(a, 'classes', q, reportCsv.classes(await this.reports.classes(q)));
  }

  @Get('teachers/csv')
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', 'attachment; filename="ustads.csv"')
  @ApiProduces('text/csv')
  async teachersCsv(
    @CurrentActor() a: Actor,
    @Query({ schema: teachersReportQuerySchema }) q: TeachersReportQuery,
  ) {
    const first = await this.reports.teachers({ ...q, cursor: undefined });
    const items = [...first.items];
    let cursor = first.nextCursor;
    while (cursor && items.length < EXPORT_MAX_ROWS) {
      const page = await this.reports.teachers({ ...q, cursor });
      items.push(...page.items);
      cursor = page.nextCursor;
    }
    return this.logged(a, 'teachers', q, reportCsv.teachers({ ...first, items, nextCursor: null }));
  }

  /** Exports carry personal data: each one is recorded in the audit trail. */
  private async logged(actor: Actor, report: string, query: object, csv: string): Promise<string> {
    await this.audit.record({
      actorId: actor.userId,
      action: 'report.exported',
      entityType: 'report',
      entityId: report,
      metadata: JSON.parse(JSON.stringify(query)) as Record<string, string>,
    });
    return csv;
  }
}
