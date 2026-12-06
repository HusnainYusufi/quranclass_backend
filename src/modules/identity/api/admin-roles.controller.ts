import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { RolesUseCases } from '../application/roles.use-cases.js';
import {
  type AdminUserDetailView,
  adminUserDetailSchema,
  adminUserPageSchema,
  type AdminUserView,
  type CreateRoleBody,
  createRoleSchema,
  permissionViewSchema,
  roleViewSchema,
  type RoleView,
  type SetRolePermissionsBody,
  setRolePermissionsSchema,
  type UserQuery,
  userQuerySchema,
} from '../staff.contracts.js';

const roleKey = z.string().regex(/^[a-z][a-z0-9_]{2,40}$/);

/** Configurable staff roles and the permission catalogue (PRD §3). */
@ApiTags('admin: roles')
@ApiBearerAuth()
@RequirePermissions(Permission.StaffManage)
@Controller('admin')
export class AdminRolesController {
  constructor(private readonly roles: RolesUseCases) {}

  @Get('roles')
  @ApiZodResponse(200, z.array(roleViewSchema))
  listRoles(): Promise<RoleView[]> {
    return this.roles.listRoles();
  }

  /** One role with its permissions. */
  @Get('roles/:key')
  @ApiZodResponse(200, roleViewSchema)
  getRole(@Param('key', { schema: roleKey }) key: string): Promise<RoleView> {
    return this.roles.getRole(key);
  }

  @Post('roles')
  @ApiZodResponse(201, roleViewSchema)
  createRole(
    @CurrentActor() actor: Actor,
    @Body({ schema: createRoleSchema }) body: CreateRoleBody,
  ): Promise<RoleView> {
    return this.roles.createRole(actor, body);
  }

  @Put('roles/:key/permissions')
  @ApiZodResponse(200, roleViewSchema)
  setPermissions(
    @CurrentActor() actor: Actor,
    @Param('key', { schema: roleKey }) key: string,
    @Body({ schema: setRolePermissionsSchema }) body: SetRolePermissionsBody,
  ): Promise<RoleView> {
    return this.roles.setPermissions(actor, key, body);
  }

  @Get('permissions')
  @ApiZodResponse(200, z.array(permissionViewSchema))
  listPermissions(): { key: string; description: string }[] {
    return this.roles.listPermissions();
  }

  /** Find people across the platform: students, parents, Ustads and staff. */
  @Get('users')
  @RequirePermissions(Permission.StudentsRead)
  @ApiZodResponse(200, adminUserPageSchema)
  searchUsers(@Query({ schema: userQuerySchema }) query: UserQuery): Promise<Page<AdminUserView>> {
    return this.roles.searchUsers(query);
  }

  /** One person: roles, status, contact details and linked learner and Ustad profiles. */
  @Get('users/:id')
  @RequirePermissions(Permission.StudentsRead)
  @ApiZodResponse(200, adminUserDetailSchema)
  getUser(@Param('id', { schema: z.uuid() }) id: string): Promise<AdminUserDetailView> {
    return this.roles.getUser(id);
  }
}
