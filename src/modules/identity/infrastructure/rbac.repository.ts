import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import type { SystemRoleDefinition } from '../domain/system-roles.js';

/** Arbitrary constant: serializes catalogue sync across API instances. */
const CATALOGUE_LOCK_ID = 7_301_001;

@Injectable()
export class RbacRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Upserts permission rows from code and creates missing system roles with
   * their default permissions. Existing role-permission choices are kept.
   */
  async syncCatalogue(
    permissions: readonly { key: string; description: string }[],
    roles: readonly SystemRoleDefinition[],
  ): Promise<{ createdRoles: string[] }> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CATALOGUE_LOCK_ID})`;
      for (const permission of permissions) {
        await tx.permission.upsert({
          where: { key: permission.key },
          create: permission,
          update: { description: permission.description },
        });
      }
      const existing = new Set(
        (
          await tx.role.findMany({
            where: { key: { in: roles.map((role) => role.key) } },
            select: { key: true },
          })
        ).map((role) => role.key),
      );
      const createdRoles: string[] = [];
      for (const role of roles) {
        if (existing.has(role.key)) {
          await tx.role.update({
            where: { key: role.key },
            data: { isSystem: true, kind: role.kind },
          });
          continue;
        }
        await tx.role.create({
          data: {
            key: role.key,
            name: role.name,
            description: role.description,
            kind: role.kind,
            isSystem: true,
            permissions: {
              create: role.defaultPermissions.map((permissionKey) => ({ permissionKey })),
            },
          },
        });
        createdRoles.push(role.key);
      }
      return { createdRoles };
    });
  }

  /** Idempotent. @returns true when the user did not have the role before. */
  async grantRole(
    userId: string,
    roleKey: string,
    grantedById: string | null,
    tx: Tx,
  ): Promise<boolean> {
    const role = await tx.role.findUniqueOrThrow({ where: { key: roleKey }, select: { id: true } });
    const result = await tx.userRole.createMany({
      data: [{ userId, roleId: role.id, grantedById }],
      skipDuplicates: true,
    });
    return result.count === 1;
  }

  /** Active users holding a permission, super admins included. */
  async usersWithPermission(permission: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT DISTINCT u.id FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      LEFT JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission_key = ${permission}
      WHERE u.status = 'ACTIVE' AND (r.key = 'super_admin' OR rp.permission_key IS NOT NULL)`);
    return rows.map((row) => row.id);
  }

  async userHasPermission(userId: string, permission: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ found: boolean }[]>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1 FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id
        LEFT JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission_key = ${permission}
        WHERE ur.user_id = ${userId}::uuid AND (r.key = 'super_admin' OR rp.permission_key IS NOT NULL)
      ) AS found`);
    return rows[0]?.found ?? false;
  }
}
