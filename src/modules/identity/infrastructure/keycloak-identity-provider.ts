import KcAdminClient from '@keycloak/keycloak-admin-client';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decodeJwt } from 'jose';
import { ConflictError, UnavailableError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import type {
  IdentityProvider,
  KeycloakRealmRole,
  LoginFailure,
  RequiredAction,
} from '../application/identity-provider.js';

const REQUEST_TIMEOUT_MS = 10_000;
/** Renew the service-account token this long before it expires. */
const TOKEN_RENEWAL_MARGIN_MS = 30_000;
const SETUP_LINK_LIFESPAN_SECONDS = 7 * 24 * 60 * 60;

/** Keycloak admin REST calls, made as the API's service account. */
@Injectable()
export class KeycloakIdentityProvider implements IdentityProvider {
  private readonly logger = new Logger(KeycloakIdentityProvider.name);
  private readonly client: KcAdminClient;
  private readonly roleIds = new Map<KeycloakRealmRole, string>();
  private tokenExpiresAt = 0;
  private authenticating: Promise<void> | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {
    this.client = new KcAdminClient({
      baseUrl: config.get('KEYCLOAK_URL', { infer: true }),
      realmName: config.get('KEYCLOAK_REALM', { infer: true }),
    });
  }

  async createUser(input: {
    email: string;
    fullName: string;
    requiredActions?: readonly RequiredAction[];
  }): Promise<{ id: string }> {
    const [firstName, ...rest] = input.fullName.trim().split(/\s+/);
    return this.call('create user', (client) =>
      client.users.create({
        username: input.email,
        email: input.email,
        firstName,
        lastName: rest.join(' ') || firstName,
        enabled: true,
        emailVerified: false,
        requiredActions: [...(input.requiredActions ?? [])],
      }),
    );
  }

  async assignRealmRole(userId: string, role: KeycloakRealmRole): Promise<void> {
    const roleId = await this.roleId(role);
    await this.call('assign role', (client) =>
      client.users.addRealmRoleMappings({ id: userId, roles: [{ id: roleId, name: role }] }),
    );
  }

  async removeRealmRole(userId: string, role: KeycloakRealmRole): Promise<void> {
    const roleId = await this.roleId(role);
    await this.call('remove role', (client) =>
      client.users.delRealmRoleMappings({ id: userId, roles: [{ id: roleId, name: role }] }),
    );
  }

  async sendAccountSetupEmail(userId: string): Promise<void> {
    await this.sendRequiredActionsEmail(userId, ['UPDATE_PASSWORD', 'VERIFY_EMAIL']);
  }

  async sendRequiredActionsEmail(
    userId: string,
    actions: readonly RequiredAction[],
  ): Promise<void> {
    await this.call('send account setup email', (client) =>
      client.users.executeActionsEmail({
        id: userId,
        actions: [...actions],
        clientId: this.config.get('KEYCLOAK_PORTAL_CLIENT_ID', { infer: true }),
        redirectUri: this.config.get('PORTAL_URL', { infer: true }),
        lifespan: SETUP_LINK_LIFESPAN_SECONDS,
      }),
    );
  }

  async setEnabled(userId: string, enabled: boolean): Promise<void> {
    await this.call(enabled ? 'enable user' : 'disable user', (client) =>
      client.users.update({ id: userId }, { enabled }),
    );
  }

  async endSessions(userId: string): Promise<void> {
    await this.call('log out user', (client) => client.users.logout({ id: userId }));
  }

  async deleteUser(userId: string): Promise<void> {
    await this.call('delete user', (client) => client.users.del({ id: userId }));
  }

  async listLoginFailures(sinceMs: number, max: number): Promise<LoginFailure[]> {
    const realm = this.config.get('KEYCLOAK_REALM', { infer: true });
    // dateFrom is a calendar day (UTC); finer filtering happens below.
    const dateFrom = new Date(sinceMs).toISOString().slice(0, 10);
    const events = await this.call('list login events', (client) =>
      client.realms.findEvents({ realm, type: ['LOGIN_ERROR'], dateFrom, first: 0, max }),
    );
    return events
      .filter((event) => typeof event.time === 'number' && event.time > sinceMs)
      .map((event) => ({
        time: event.time!,
        keycloakUserId: event.userId ?? null,
        ipAddress: event.ipAddress ?? null,
        error: event.error ?? 'unknown',
        username:
          typeof event.details?.['username'] === 'string' ? event.details['username'] : null,
      }))
      .sort((a, b) => a.time - b.time);
  }

  private async roleId(role: KeycloakRealmRole): Promise<string> {
    const cached = this.roleIds.get(role);
    if (cached) {
      return cached;
    }
    const representation = await this.call('find role', (client) =>
      client.roles.findOneByName({ name: role }),
    );
    if (!representation?.id) {
      throw new UnavailableError(
        'identity-provider-misconfigured',
        `Realm role "${role}" does not exist in Keycloak.`,
      );
    }
    this.roleIds.set(role, representation.id);
    return representation.id;
  }

  /** Runs one admin call with a fresh token and a timeout, mapping failures to domain errors. */
  private async call<T>(operation: string, run: (client: KcAdminClient) => Promise<T>): Promise<T> {
    try {
      await this.ensureToken();
      return await withTimeout(run(this.client), REQUEST_TIMEOUT_MS);
    } catch (error) {
      if (httpStatusOf(error) === 409) {
        throw new ConflictError('email-in-use', 'A login with this email already exists.');
      }
      this.logger.error({ err: error, operation }, 'Keycloak admin call failed');
      throw new UnavailableError(
        'identity-provider-unavailable',
        `The identity provider could not ${operation}.`,
      );
    }
  }

  private async ensureToken(): Promise<void> {
    if (Date.now() < this.tokenExpiresAt - TOKEN_RENEWAL_MARGIN_MS) {
      return;
    }
    this.authenticating ??= this.authenticate().finally(() => {
      this.authenticating = null;
    });
    await this.authenticating;
  }

  private async authenticate(): Promise<void> {
    await withTimeout(
      this.client.auth({
        grantType: 'client_credentials',
        clientId: this.config.get('KEYCLOAK_ADMIN_CLIENT_ID', { infer: true }),
        clientSecret: this.config.get('KEYCLOAK_ADMIN_CLIENT_SECRET', { infer: true }),
      }),
      REQUEST_TIMEOUT_MS,
    );
    const token = await this.client.getAccessToken();
    const expiresAt = token ? decodeJwt(token).exp : undefined;
    this.tokenExpiresAt = expiresAt ? expiresAt * 1000 : Date.now() + 60_000;
  }
}

function httpStatusOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'response' in error) {
    const { response } = error as { response?: { status?: unknown } };
    return typeof response?.status === 'number' ? response.status : undefined;
  }
  return undefined;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
