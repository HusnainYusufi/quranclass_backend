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
  deleteUser(userId: string): Promise<void>;
}

export const IDENTITY_PROVIDER = Symbol('IDENTITY_PROVIDER');
