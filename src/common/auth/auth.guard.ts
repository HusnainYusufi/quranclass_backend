import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import type { Env } from '../../config/env.js';
import {
  SecurityEvents,
  SecurityEventType,
} from '../../infrastructure/security/security-events.js';
import { ForbiddenError } from '../errors/domain-error.js';
import { AccessTokenVerifier, InvalidTokenError } from './access-token.verifier.js';
import {
  ANY_PERMISSIONS,
  type AuthenticatedRequest,
  IS_PUBLIC,
  REQUIRED_PERMISSIONS,
  REQUIRED_ROLES,
} from './decorators.js';
import type { Permission } from './permissions.js';
import { type Actor, ACTOR_RESOLVER, type ActorResolver } from './principal.js';
import type { Role } from './role.js';

/**
 * Global guard. Every route requires a valid access token unless marked
 * @Public(). Roles and permissions come from the database through the actor
 * resolver, never from the token or the request.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);
  private readonly staffMfaRequired: boolean;

  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: AccessTokenVerifier,
    @Inject(ACTOR_RESOLVER) private readonly actors: ActorResolver,
    private readonly security: SecurityEvents,
    config: ConfigService<Env, true>,
  ) {
    this.staffMfaRequired = config.get('STAFF_MFA_REQUIRED', { infer: true });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    const token = bearerToken(request.headers.authorization);
    if (!token) {
      throw unauthorized(response, 'A bearer access token is required.');
    }

    let principal;
    try {
      principal = await this.verifier.verify(token);
    } catch (error) {
      if (error instanceof InvalidTokenError) {
        throw unauthorized(response, error.message, 'invalid_token');
      }
      throw error;
    }
    if (!principal.emailVerified) {
      throw new ForbiddenError('email-not-verified', 'Verify your email address first.');
    }

    const actor = await this.actors.resolve(principal);
    request.actor = actor;

    try {
      this.checkRoles(actor, this.reflector.getAllAndOverride<Role[]>(REQUIRED_ROLES, targets));
      this.checkPermissions(
        actor,
        this.reflector.getAllAndOverride<Permission[]>(REQUIRED_PERMISSIONS, targets),
      );
      this.checkAnyPermission(
        actor,
        this.reflector.getAllAndOverride<Permission[]>(ANY_PERMISSIONS, targets),
      );
    } catch (error) {
      if (error instanceof ForbiddenError) {
        // Repeated refusals feed the security alert rules (PRD §28).
        await this.security.record({
          type:
            error.code === 'mfa-required'
              ? SecurityEventType.MfaRefused
              : SecurityEventType.AccessDenied,
          userId: actor.userId,
          ipAddress: request.ip ?? null,
          metadata: {
            code: error.code,
            method: request.method,
            route: routeOf(request),
          },
        });
      }
      throw error;
    }
    return true;
  }

  private checkRoles(actor: Actor, required: readonly Role[] | undefined): void {
    if (required && !required.some((role) => actor.roles.has(role))) {
      throw new ForbiddenError('role-required', 'Your account cannot use this feature.', {
        anyOf: required,
      });
    }
  }

  private checkPermissions(actor: Actor, required: readonly Permission[] | undefined): void {
    if (!required) {
      return;
    }
    const missing = required.filter((permission) => !actor.permissions.has(permission));
    if (missing.length > 0) {
      throw new ForbiddenError('permission-required', 'You do not have permission to do this.', {
        missing,
      });
    }
    this.checkStaffMfa(actor);
  }

  private checkAnyPermission(actor: Actor, anyOf: readonly Permission[] | undefined): void {
    if (!anyOf) {
      return;
    }
    if (!anyOf.some((permission) => actor.permissions.has(permission))) {
      throw new ForbiddenError('permission-required', 'You do not have permission to do this.', {
        anyOf,
      });
    }
    this.checkStaffMfa(actor);
  }

  private checkStaffMfa(actor: Actor): void {
    if (this.staffMfaRequired && !actor.mfa) {
      this.logger.warn({ userId: actor.userId }, 'Staff action refused: login without MFA');
      throw new ForbiddenError(
        'mfa-required',
        'Sign in again with your authenticator app to use staff features.',
      );
    }
  }
}

/** The matched route pattern (no IDs), or the path without its query string. */
function routeOf(request: AuthenticatedRequest): string {
  const route = (request as { route?: { path?: unknown } }).route?.path;
  const path = typeof route === 'string' ? route : (request.originalUrl ?? request.url ?? '');
  return path.split('?')[0]!.slice(0, 200);
}

/** Extracts the token from an `Authorization: Bearer <token>` header. */
export function bearerToken(header: string | undefined): string | null {
  const match = header?.match(/^Bearer ([^\s]+)$/i);
  return match?.[1] ?? null;
}

function unauthorized(
  response: Response,
  detail: string,
  error?: 'invalid_token',
): UnauthorizedException {
  response.setHeader(
    'WWW-Authenticate',
    error ? `Bearer realm="quranclass", error="${error}"` : 'Bearer realm="quranclass"',
  );
  return new UnauthorizedException(detail);
}
