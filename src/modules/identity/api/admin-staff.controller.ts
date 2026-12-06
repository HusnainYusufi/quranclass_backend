import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { StaffUseCases } from '../application/staff.use-cases.js';
import {
  type InviteResultView,
  inviteResultSchema,
  type InviteStaffBody,
  inviteStaffSchema,
  type SetStaffRolesBody,
  setStaffRolesSchema,
  staffMemberSchema,
  type StaffMemberView,
  staffPageSchema,
  type StaffQuery,
  staffQuerySchema,
  type StaffStatusBody,
  staffStatusSchema,
} from '../staff.contracts.js';

const id = z.uuid();

/** Staff accounts (PRD §3). Invited staff set a password and an authenticator app (§28). */
@ApiTags('admin: staff')
@ApiBearerAuth()
@RequirePermissions(Permission.StaffManage)
@Controller('admin/staff')
export class AdminStaffController {
  constructor(private readonly staff: StaffUseCases) {}

  @Get()
  @ApiZodResponse(200, staffPageSchema)
  list(@Query({ schema: staffQuerySchema }) query: StaffQuery): Promise<Page<StaffMemberView>> {
    return this.staff.list(query);
  }

  @Get(':id')
  @ApiZodResponse(200, staffMemberSchema)
  get(@Param('id', { schema: id }) userId: string): Promise<StaffMemberView> {
    return this.staff.get(userId);
  }

  @Post('invite')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiZodResponse(201, inviteResultSchema)
  invite(
    @CurrentActor() actor: Actor,
    @Body({ schema: inviteStaffSchema }) body: InviteStaffBody,
  ): Promise<InviteResultView> {
    return this.staff.invite(actor, body);
  }

  @Post(':id/resend-invite')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiZodResponse(200, z.object({ setupEmailSent: z.boolean() }))
  resendInvite(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) userId: string,
  ): Promise<{ setupEmailSent: boolean }> {
    return this.staff.resendInvite(actor, userId);
  }

  @Put(':id/roles')
  @ApiZodResponse(200, staffMemberSchema)
  setRoles(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) userId: string,
    @Body({ schema: setStaffRolesSchema }) body: SetStaffRolesBody,
  ): Promise<StaffMemberView> {
    return this.staff.setRoles(actor, userId, body);
  }

  @Post(':id/disable')
  @HttpCode(200)
  @ApiZodResponse(200, staffMemberSchema)
  disable(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) userId: string,
    @Body({ schema: staffStatusSchema }) body: StaffStatusBody,
  ): Promise<StaffMemberView> {
    return this.staff.disable(actor, userId, body.reason);
  }

  @Post(':id/enable')
  @HttpCode(200)
  @ApiZodResponse(200, staffMemberSchema)
  enable(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) userId: string,
    @Body({ schema: staffStatusSchema }) body: StaffStatusBody,
  ): Promise<StaffMemberView> {
    return this.staff.enable(actor, userId, body.reason);
  }
}
