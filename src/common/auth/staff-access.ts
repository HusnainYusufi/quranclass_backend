import type { Permission } from './permissions.js';
import type { Actor } from './principal.js';

/**
 * Whether the actor may use any of these staff permissions inside a use case
 * (a route open to parties and staff alike). The same rule the AuthGuard
 * applies to @RequirePermissions routes: the permission is not enough when
 * STAFF_MFA_REQUIRED is on and the login used no second factor.
 */
export function hasStaffPermission(
  actor: Actor,
  staffMfaRequired: boolean,
  ...anyOf: readonly Permission[]
): boolean {
  if (staffMfaRequired && !actor.mfa) {
    return false;
  }
  return anyOf.some((permission) => actor.permissions.has(permission));
}
