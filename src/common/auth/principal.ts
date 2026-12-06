import type { Permission } from './permissions.js';

/** Who a verified access token says the caller is. Identity only: no roles. */
export interface Principal {
  readonly keycloakId: string;
  /** Lower-cased. */
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly fullName: string;
  /** True when the login used a second factor (token `acr`). */
  readonly mfa: boolean;
}

/** A verified caller matched to their local user, with roles and permissions from the database. */
export interface Actor extends Principal {
  readonly userId: string;
  readonly roles: ReadonlySet<string>;
  readonly permissions: ReadonlySet<Permission>;
  /** Holds at least one staff role. */
  readonly isStaff: boolean;
}

/** Matches a verified principal to a local user, creating the user on first sight. */
export interface ActorResolver {
  resolve(principal: Principal): Promise<Actor>;
}

/** Injection token for the ActorResolver; the identity module provides it. */
export const ACTOR_RESOLVER = Symbol('ACTOR_RESOLVER');
