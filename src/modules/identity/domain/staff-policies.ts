import { Role } from '../../../common/auth/role.js';

/** What the policies need to know about a role. */
export interface RoleFacts {
  readonly key: string;
  readonly kind: 'CUSTOMER' | 'STAFF';
  readonly permissions: readonly string[];
}

/** Who is acting. Super admins hold every permission implicitly. */
export interface ActorFacts {
  readonly userId: string;
  readonly isSuperAdmin: boolean;
  readonly permissions: ReadonlySet<string>;
}

export interface RoleChange {
  readonly actor: ActorFacts;
  readonly targetUserId: string;
  /** The target's current staff role keys. */
  readonly currentRoles: readonly string[];
  /** The staff roles the target should hold afterwards. */
  readonly requestedRoles: readonly RoleFacts[];
  /** Active users holding super_admin right now. */
  readonly activeSuperAdmins: number;
}

/**
 * Why a staff role change is refused, as stable codes; empty when allowed.
 * Staff managers cannot hand out more power than they hold, only super admins
 * grant or remove super_admin, and the last super admin cannot lose the role.
 */
export function roleChangeBlockers(change: RoleChange): string[] {
  const blockers: string[] = [];
  const requested = new Set(change.requestedRoles.map((role) => role.key));
  const current = new Set(change.currentRoles);

  if (change.requestedRoles.some((role) => role.kind !== 'STAFF')) {
    blockers.push('customer-role-not-allowed');
  }
  const superAdminChanges = requested.has(Role.SuperAdmin) !== current.has(Role.SuperAdmin);
  if (superAdminChanges && !change.actor.isSuperAdmin) {
    blockers.push('super-admin-required');
  }
  if (!change.actor.isSuperAdmin) {
    const granted = change.requestedRoles.filter((role) => !current.has(role.key));
    if (granted.some((role) => exceeds(role.permissions, change.actor.permissions))) {
      blockers.push('permission-escalation');
    }
  }
  if (
    current.has(Role.SuperAdmin) &&
    !requested.has(Role.SuperAdmin) &&
    change.activeSuperAdmins <= 1
  ) {
    blockers.push('last-super-admin');
  }
  return blockers;
}

/** True when a role would carry permissions the actor does not hold. */
export function exceeds(permissions: readonly string[], held: ReadonlySet<string>): boolean {
  return permissions.some((permission) => !held.has(permission));
}

/** Why disabling a staff login is refused; empty when allowed. */
export function disableBlockers(input: {
  readonly actorUserId: string;
  readonly targetUserId: string;
  readonly targetIsSuperAdmin: boolean;
  readonly activeSuperAdmins: number;
}): string[] {
  const blockers: string[] = [];
  if (input.actorUserId === input.targetUserId) {
    blockers.push('cannot-disable-self');
  }
  if (input.targetIsSuperAdmin && input.activeSuperAdmins <= 1) {
    blockers.push('last-super-admin');
  }
  return blockers;
}
