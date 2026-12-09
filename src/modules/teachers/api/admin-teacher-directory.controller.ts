import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { AdminQueries } from '../application/admin.queries.js';
import {
  type TeacherDirectoryEntry,
  teacherDirectoryPageSchema,
  type TeacherDirectoryQuery,
  teacherDirectoryQuerySchema,
} from '../teachers.contracts.js';

/**
 * Read-only Ustad list for pickers outside teacher management, such as
 * commission rules or report filters. Managing Ustads stays on
 * `/admin/teachers` with teachers.manage.
 */
@ApiTags('admin: teachers')
@ApiBearerAuth()
@RequireAnyPermission(
  Permission.TeachersManage,
  Permission.TeachersApprove,
  Permission.CatalogManage,
  Permission.SettingsManage,
  Permission.BookingsManage,
  Permission.PaymentsVerify,
  Permission.PayoutsManage,
  Permission.RefundsManage,
  Permission.ReportsRead,
)
@Controller('admin/teacher-directory')
export class AdminTeacherDirectoryController {
  constructor(private readonly queries: AdminQueries) {}

  @Get()
  @ApiZodResponse(200, teacherDirectoryPageSchema)
  list(
    @Query({ schema: teacherDirectoryQuerySchema }) query: TeacherDirectoryQuery,
  ): Promise<Page<TeacherDirectoryEntry>> {
    return this.queries.teacherDirectory(query);
  }
}
