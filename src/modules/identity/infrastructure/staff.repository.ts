import { Injectable } from '@nestjs/common';
import { Role } from '../../../common/auth/role.js';
import type { AccountType, Prisma, UserStatus } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

const userWithRoles = {
  roles: {
    include: { role: { include: { permissions: { select: { permissionKey: true } } } } },
  },
} satisfies Prisma.UserInclude;

export type UserWithRoles = Prisma.UserGetPayload<{ include: typeof userWithRoles }>;

const roleWithDetails = {
  permissions: { select: { permissionKey: true } },
  _count: { select: { users: true } },
} satisfies Prisma.RoleInclude;

export type RoleWithDetails = Prisma.RoleGetPayload<{ include: typeof roleWithDetails }>;

/** A staff member: a STAFF account, or anyone holding a STAFF-kind role. */
const isStaff = {
  OR: [{ accountType: 'STAFF' }, { roles: { some: { role: { kind: 'STAFF' } } } }],
} satisfies Prisma.UserWhereInput;

/** Lock key that serializes staff role and status changes (last-super-admin rule). */
const STAFF_CHANGE_LOCK = 'identity.staff-change';

/** Staff accounts, roles and permissions (PRD §3). */
@Injectable()
export class StaffRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listStaff(query: {
    q?: string | undefined;
    permission?: string | undefined;
    activeOnly?: boolean;
    cursor?: string | undefined;
    limit: number;
  }): Promise<UserWithRoles[]> {
    return this.prisma.user.findMany({
      where: {
        AND: [
          isStaff,
          query.q ? matches(query.q) : {},
          query.permission ? holds(query.permission) : {},
          query.activeOnly ? { status: 'ACTIVE' } : {},
        ],
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: userWithRoles,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
  }

  findUser(userId: string, tx: Tx = this.prisma): Promise<UserWithRoles | null> {
    return tx.user.findUnique({ where: { id: userId }, include: userWithRoles });
  }

  async emailInUse(email: string): Promise<boolean> {
    return (await this.prisma.user.count({ where: { email } })) > 0;
  }

  createStaffUser(
    input: { keycloakId: string; email: string; fullName: string },
    tx: Tx,
  ): Promise<{ id: string }> {
    return tx.user.create({
      data: { ...input, accountType: 'STAFF', onboardedAt: new Date() },
      select: { id: true },
    });
  }

  /** Serializes staff role and status changes until the transaction ends. */
  async lockStaffChanges(tx: Tx): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${STAFF_CHANGE_LOCK}))`;
  }

  async countActiveSuperAdmins(tx: Tx = this.prisma): Promise<number> {
    return tx.user.count({
      where: { status: 'ACTIVE', roles: { some: { role: { key: Role.SuperAdmin } } } },
    });
  }

  rolesByKeys(keys: readonly string[], tx: Tx = this.prisma): Promise<RoleWithDetails[]> {
    return tx.role.findMany({ where: { key: { in: [...keys] } }, include: roleWithDetails });
  }

  findRole(key: string, tx: Tx = this.prisma): Promise<RoleWithDetails | null> {
    return tx.role.findUnique({ where: { key }, include: roleWithDetails });
  }

  listRoles(): Promise<RoleWithDetails[]> {
    return this.prisma.role.findMany({
      include: roleWithDetails,
      orderBy: [{ kind: 'asc' }, { isSystem: 'desc' }, { name: 'asc' }],
    });
  }

  /** Makes the user's STAFF roles exactly `roleIds`; customer roles are untouched. */
  async replaceStaffRoles(
    userId: string,
    roleIds: readonly string[],
    grantedById: string,
    tx: Tx,
  ): Promise<void> {
    await tx.userRole.deleteMany({
      where: { userId, role: { kind: 'STAFF' }, roleId: { notIn: [...roleIds] } },
    });
    if (roleIds.length > 0) {
      await tx.userRole.createMany({
        data: roleIds.map((roleId) => ({ userId, roleId, grantedById })),
        skipDuplicates: true,
      });
    }
  }

  async setStatus(userId: string, from: UserStatus, to: UserStatus, tx: Tx): Promise<boolean> {
    const result = await tx.user.updateMany({
      where: { id: userId, status: from },
      data: { status: to },
    });
    return result.count === 1;
  }

  createRole(
    input: {
      key: string;
      name: string;
      description: string | null;
      permissions: readonly string[];
    },
    tx: Tx,
  ): Promise<RoleWithDetails> {
    return tx.role.create({
      data: {
        key: input.key,
        name: input.name,
        description: input.description,
        kind: 'STAFF',
        isSystem: false,
        permissions: { create: input.permissions.map((permissionKey) => ({ permissionKey })) },
      },
      include: roleWithDetails,
    });
  }

  async replaceRolePermissions(
    roleId: string,
    permissions: readonly string[],
    tx: Tx,
  ): Promise<void> {
    await tx.rolePermission.deleteMany({
      where: { roleId, permissionKey: { notIn: [...permissions] } },
    });
    if (permissions.length > 0) {
      await tx.rolePermission.createMany({
        data: permissions.map((permissionKey) => ({ roleId, permissionKey })),
        skipDuplicates: true,
      });
    }
  }

  async searchUsers(query: {
    q?: string;
    accountType?: AccountType;
    status?: UserStatus;
    cursor?: string;
    limit: number;
  }): Promise<UserWithRoles[]> {
    return this.prisma.user.findMany({
      where: {
        ...(query.q ? matches(query.q) : {}),
        ...(query.accountType ? { accountType: query.accountType } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: userWithRoles,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
  }
}

/** Holds the permission through a role, or is a super admin (who holds every permission). */
function holds(permission: string): Prisma.UserWhereInput {
  return {
    roles: {
      some: {
        role: {
          OR: [
            { key: Role.SuperAdmin },
            { kind: 'STAFF', permissions: { some: { permissionKey: permission } } },
          ],
        },
      },
    },
  };
}

function matches(q: string): Prisma.UserWhereInput {
  const term = q.trim();
  return {
    OR: [
      { fullName: { contains: term, mode: 'insensitive' } },
      { email: { contains: term.toLowerCase() } },
      { phone: { contains: term } },
    ],
  };
}
