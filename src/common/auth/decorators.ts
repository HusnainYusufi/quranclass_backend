import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Permission } from './permissions.js';
import type { Actor } from './principal.js';
import type { Role } from './role.js';

export const IS_PUBLIC = 'auth:isPublic';
export const REQUIRED_ROLES = 'auth:requiredRoles';
export const REQUIRED_PERMISSIONS = 'auth:requiredPermissions';
export const ANY_PERMISSIONS = 'auth:anyPermissions';

export type AuthenticatedRequest = Request & { actor?: Actor };

/** The route needs no login. The guard skips it entirely, so no actor is available. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * The caller needs at least one of these roles. Used for customer routes;
 * ownership is still checked in the use case.
 */
export const RequireRoles = (...roles: [Role, ...Role[]]) => SetMetadata(REQUIRED_ROLES, roles);

/**
 * The caller needs every one of these permissions. Used for staff routes.
 * When STAFF_MFA_REQUIRED is on, the login must also have used a second factor.
 */
export const RequirePermissions = (...permissions: [Permission, ...Permission[]]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

/**
 * The caller needs at least one of these permissions. For read-only staff
 * lookups shared by several roles, such as pickers and reference data.
 * Checked in addition to any @RequirePermissions on the route or controller,
 * so put it on a controller without one. Staff MFA applies as above.
 */
export const RequireAnyPermission = (...permissions: [Permission, ...Permission[]]) =>
  SetMetadata(ANY_PERMISSIONS, permissions);

/** The authenticated caller. Only valid on routes that are not @Public(). */
export const CurrentActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Actor => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.actor) {
      throw new UnauthorizedException('This route requires a logged-in user.');
    }
    return request.actor;
  },
);
