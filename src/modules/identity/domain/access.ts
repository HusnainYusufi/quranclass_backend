import {
  ALL_PERMISSIONS,
  isPermission,
  type Permission,
} from '../../../common/auth/permissions.js';
import { Role } from '../../../common/auth/role.js';
import { RoleKind } from '../../../generated/prisma/enums.js';

export interface RoleGrant {
  readonly key: string;
  readonly kind: RoleKind;
  readonly permissionKeys: readonly string[];
}

export interface Access {
  readonly roles: ReadonlySet<string>;
  readonly permissions: ReadonlySet<Permission>;
  readonly isStaff: boolean;
}

/** Effective access from a user's roles. Super admins hold every permission. */
export function accessOf(grants: readonly RoleGrant[]): Access {
  const roles = new Set(grants.map((grant) => grant.key));
  const permissions = roles.has(Role.SuperAdmin)
    ? new Set(ALL_PERMISSIONS)
    : new Set(grants.flatMap((grant) => grant.permissionKeys).filter(isPermission));
  return { roles, permissions, isStaff: grants.some((grant) => grant.kind === RoleKind.STAFF) };
}
