import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Permission, RequireAnyPermission } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import {
  type AgreementRegisterQuery,
  agreementRegisterQuerySchema,
  registeredAgreementDetailSchema,
  type RegisteredAgreementDetailView,
  registeredAgreementPageSchema,
  type RegisteredAgreementView,
  teacherAgreementPageSchema,
  type TeacherAgreementRecordView,
} from '../agreements-register.contracts.js';
import { AgreementsRegisterQueries } from '../application/agreements-register.queries.js';

/** The agreements register (PRD §18): booking agreements and Ustad agreement acceptances. */
@ApiTags('admin: agreements')
@ApiBearerAuth()
@RequireAnyPermission(Permission.BookingsManage, Permission.TeachersManage, Permission.AuditRead)
@Controller('admin/agreements')
export class AdminAgreementsController {
  constructor(private readonly register: AgreementsRegisterQueries) {}

  @Get('bookings')
  @RequireAnyPermission(Permission.BookingsManage, Permission.AuditRead)
  @ApiZodResponse(200, registeredAgreementPageSchema)
  bookings(
    @Query({ schema: agreementRegisterQuerySchema }) query: AgreementRegisterQuery,
  ): Promise<Page<RegisteredAgreementView>> {
    return this.register.listBookingAgreements(query);
  }

  /** The stored terms snapshot and acceptance records of one agreement. */
  @Get('bookings/:id')
  @RequireAnyPermission(Permission.BookingsManage, Permission.AuditRead)
  @ApiZodResponse(200, registeredAgreementDetailSchema)
  booking(@Param('id', { schema: z.uuid() }) id: string): Promise<RegisteredAgreementDetailView> {
    return this.register.getBookingAgreement(id);
  }

  @Get('ustads')
  @RequireAnyPermission(Permission.TeachersManage, Permission.AuditRead)
  @ApiZodResponse(200, teacherAgreementPageSchema)
  ustads(
    @Query({ schema: agreementRegisterQuerySchema }) query: AgreementRegisterQuery,
  ): Promise<Page<TeacherAgreementRecordView>> {
    return this.register.listTeacherAgreements(query);
  }
}
