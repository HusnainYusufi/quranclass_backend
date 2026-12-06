import { Injectable } from '@nestjs/common';
import { ALL_PERMISSIONS, PERMISSION_DESCRIPTIONS } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { Role } from '../../../common/auth/role.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { exceeds } from '../domain/staff-policies.js';
import { StaffRepository } from '../infrastructure/staff.repository.js';
import type {
  AdminUserDetailView,
  AdminUserView,
  CreateRoleBody,
  RoleView,
  SetRolePermissionsBody,
  UserQuery,
} from '../staff.contracts.js';
import { ProfileLinksRegistry } from './profile-links.js';
import { toAdminUser, toAdminUserDetail, toRoleView } from './staff-views.js';

/** Roles and permissions administration (PRD §3: configurable permissions). */
@Injectable()
export class RolesUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staff: StaffRepository,
    private readonly audit: AuditFacade,
    private readonly profileLinks: ProfileLinksRegistry,
  ) {}

  async listRoles(): Promise<RoleView[]> {
    return (await this.staff.listRoles()).map(toRoleView);
  }

  async getRole(key: string): Promise<RoleView> {
    const role = await this.staff.findRole(key);
    if (!role) {
      throw new NotFoundError('role-not-found', 'The role does not exist.');
    }
    return toRoleView(role);
  }

  listPermissions(): { key: string; description: string }[] {
    return ALL_PERMISSIONS.map((key) => ({ key, description: PERMISSION_DESCRIPTIONS[key] }));
  }

  async createRole(actor: Actor, body: CreateRoleBody): Promise<RoleView> {
    this.assertCanGrant(actor, body.permissions);
    try {
      const role = await this.prisma.$transaction(async (tx) => {
        const created = await this.staff.createRole(
          {
            key: body.key,
            name: body.name,
            description: body.description ?? null,
            permissions: body.permissions,
          },
          tx,
        );
        await this.audit.record(
          {
            actorId: actor.userId,
            action: 'role.created',
            entityType: 'role',
            entityId: created.id,
            metadata: { key: body.key, permissions: body.permissions },
          },
          tx,
        );
        return created;
      });
      return toRoleView(role);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('role-exists', 'A role with this key already exists.');
      }
      throw error;
    }
  }

  /** Replaces a staff role's permissions. super_admin is fixed; customer roles hold none. */
  async setPermissions(actor: Actor, key: string, body: SetRolePermissionsBody): Promise<RoleView> {
    const role = await this.staff.findRole(key);
    if (!role) {
      throw new NotFoundError('role-not-found', 'The role does not exist.');
    }
    if (role.key === Role.SuperAdmin) {
      throw new InvalidStateError('super-admin-role-fixed', 'Super admins hold every permission.');
    }
    if (role.kind !== 'STAFF') {
      throw new InvalidStateError(
        'customer-role-permissions',
        'Customer roles do not carry staff permissions.',
      );
    }
    const before = role.permissions.map((permission) => permission.permissionKey);
    const added = body.permissions.filter((permission) => !before.includes(permission));
    this.assertCanGrant(actor, added);
    await this.prisma.$transaction(async (tx) => {
      await this.staff.replaceRolePermissions(role.id, body.permissions, tx);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'role.permissions_changed',
          entityType: 'role',
          entityId: role.id,
          metadata: { key, before, after: body.permissions },
        },
        tx,
      );
    });
    const updated = await this.staff.findRole(key);
    if (!updated) {
      throw new NotFoundError('role-not-found', 'The role does not exist.');
    }
    return toRoleView(updated);
  }

  async searchUsers(query: UserQuery): Promise<Page<AdminUserView>> {
    const rows = await this.staff.searchUsers(query);
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toAdminUser), nextCursor: page.nextCursor };
  }

  async getUser(userId: string): Promise<AdminUserDetailView> {
    const user = await this.staff.findUser(userId);
    if (!user) {
      throw new NotFoundError('user-not-found', 'The user does not exist.');
    }
    return toAdminUserDetail(user, await this.profileLinks.forUser(user.id));
  }

  private assertCanGrant(actor: Actor, permissions: readonly string[]): void {
    if (!actor.roles.has(Role.SuperAdmin) && exceeds(permissions, actor.permissions)) {
      throw new ForbiddenError(
        'permission-escalation',
        'You cannot grant permissions you do not hold yourself.',
      );
    }
  }
}
