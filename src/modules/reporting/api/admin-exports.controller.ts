import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { AuditFacade } from '../../audit/index.js';
import { type ExportKind, ExportsQueries } from '../application/exports.queries.js';
import { type ExportQuery, exportQuerySchema } from '../insights.contracts.js';

const CSV = 'text/csv; charset=utf-8';
const disposition = (kind: ExportKind) => `attachment; filename="${kind}.csv"`;

/**
 * CSV exports of the main admin lists (PRD §31). Each needs reports.read and
 * the permission that guards the list itself, and is recorded in the audit
 * trail because the files carry personal data.
 */
@ApiTags('admin: exports')
@ApiBearerAuth()
@Controller('admin/exports')
export class AdminExportsController {
  constructor(
    private readonly exports: ExportsQueries,
    private readonly audit: AuditFacade,
  ) {}

  @Get('payments.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.PaymentsVerify)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('payments'))
  @ApiProduces('text/csv')
  payments(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'payments', q);
  }

  @Get('invoices.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.LedgerRead)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('invoices'))
  @ApiProduces('text/csv')
  invoices(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'invoices', q);
  }

  @Get('payouts.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.PayoutsManage)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('payouts'))
  @ApiProduces('text/csv')
  payouts(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'payouts', q);
  }

  @Get('bookings.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.BookingsManage)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('bookings'))
  @ApiProduces('text/csv')
  bookings(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'bookings', q);
  }

  @Get('learners.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.StudentsRead)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('learners'))
  @ApiProduces('text/csv')
  learners(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'learners', q);
  }

  @Get('ustads.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.TeachersManage)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('ustads'))
  @ApiProduces('text/csv')
  ustads(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'ustads', q);
  }

  @Get('tickets.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.SupportHandle)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('tickets'))
  @ApiProduces('text/csv')
  tickets(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'tickets', q);
  }

  @Get('reviews.csv')
  @RequirePermissions(Permission.ReportsRead, Permission.ReviewsModerate)
  @Header('Content-Type', CSV)
  @Header('Content-Disposition', disposition('reviews'))
  @ApiProduces('text/csv')
  reviews(@CurrentActor() a: Actor, @Query({ schema: exportQuerySchema }) q: ExportQuery) {
    return this.run(a, 'reviews', q);
  }

  private async run(actor: Actor, kind: ExportKind, query: ExportQuery): Promise<string> {
    const { csv, rows } = await this.exports.csv(kind, query, {
      hideSafeguarding: !actor.permissions.has(Permission.SupportSafeguarding),
    });
    await this.audit.record({
      actorId: actor.userId,
      action: 'export.downloaded',
      entityType: 'export',
      entityId: kind,
      metadata: { from: query.from ?? null, to: query.to ?? null, rows },
    });
    return csv;
  }
}
