import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { StaffUseCases } from '../application/staff.use-cases.js';
import {
  type StaffDirectoryEntry,
  staffDirectoryPageSchema,
  type StaffQuery,
  staffQuerySchema,
} from '../staff.contracts.js';

/**
 * Read-only list of active staff for pickers, such as choosing an interviewer
 * (`?permission=interviews.manage`). Names and emails only; managing staff
 * stays on `/admin/staff` with staff.manage.
 */
@ApiTags('admin: staff')
@ApiBearerAuth()
@RequireAnyPermission(
  Permission.StaffManage,
  Permission.InterviewsManage,
  Permission.TeacherApplicationsReview,
  Permission.SupportHandle,
  Permission.SupportSafeguarding,
)
@Controller('admin/staff-directory')
export class AdminStaffDirectoryController {
  constructor(private readonly staff: StaffUseCases) {}

  @Get()
  @ApiZodResponse(200, staffDirectoryPageSchema)
  list(@Query({ schema: staffQuerySchema }) query: StaffQuery): Promise<Page<StaffDirectoryEntry>> {
    return this.staff.directory(query);
  }
}
