/**
 * The only Keycloak realm role the platform sets. Keycloak's browser flow
 * requires OTP for it, which makes MFA mandatory for staff (PRD §28).
 * Business roles and permissions live in the database, not in Keycloak.
 */
export type KeycloakRealmRole = 'staff';

/** Actions Keycloak asks the user to complete from the emailed link. */
export type RequiredAction = 'VERIFY_EMAIL' | 'UPDATE_PASSWORD' | 'CONFIGURE_TOTP';

/**
 * Admin operations on the identity provider (Keycloak). A port, so tests and
 * a future provider swap need no change to the use cases.
 */
export interface IdentityProvider {
  /** @throws ConflictError "email-in-use" if a login with this email exists. */
  createUser(input: {
    email: string;
    fullName: string;
    requiredActions?: readonly RequiredAction[];
  }): Promise<{ id: string }>;
  /** Idempotent: assigning a role the user already has does nothing. */
  assignRealmRole(userId: string, role: KeycloakRealmRole): Promise<void>;
  /** Idempotent: removing a role the user does not have does nothing. */
  removeRealmRole(userId: string, role: KeycloakRealmRole): Promise<void>;
  /** Emails a link to set a password and verify the address. */
  sendAccountSetupEmail(userId: string): Promise<void>;
  /** Emails a link to complete the given actions, for example staff onboarding with OTP. */
  sendRequiredActionsEmail(userId: string, actions: readonly RequiredAction[]): Promise<void>;
  /** Enables or disables the login. A disabled login cannot get new tokens. */
  setEnabled(userId: string, enabled: boolean): Promise<void>;
  /** Ends every session of the login, so refresh tokens stop working at once. */
  endSessions(userId: string): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  /**
   * Failed sign-ins since `sinceMs`, oldest first, at most `max`. Needs
   * events enabled in the realm and view-events for the service account.
   */
  listLoginFailures(sinceMs: number, max: number): Promise<LoginFailure[]>;
}

/** One failed sign-in recorded by Keycloak's event store. */
export interface LoginFailure {
  /** Epoch milliseconds, as Keycloak stores it. */
  readonly time: number;
  /** Keycloak user ID; null when the username matched no account. */
  readonly keycloakUserId: string | null;
  readonly ipAddress: string | null;
  /** Keycloak error code, for example "invalid_user_credentials" or "user_temporarily_disabled". */
  readonly error: string;
  /** The username typed, when Keycloak recorded it. */
  readonly username: string | null;
}

export const IDENTITY_PROVIDER = Symbol('IDENTITY_PROVIDER');
