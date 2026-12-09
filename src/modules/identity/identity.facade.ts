import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Permission } from '../../common/auth/permissions.js';
import type { Actor, ActorResolver, Principal } from '../../common/auth/principal.js';
import { Role } from '../../common/auth/role.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/domain-error.js';
import type { Env } from '../../config/env.js';
import { type ConsentType, UserStatus, type User } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../audit/index.js';
import { StorageFacade } from '../storage/index.js';
import { IDENTITY_PROVIDER, type IdentityProvider } from './application/identity-provider.js';
import { ProfileLinksRegistry } from './application/profile-links.js';
import { accessOf } from './domain/access.js';
import { isoDate, type MeResponse } from './identity.contracts.js';
import { ConsentRepository, type NewConsent } from './infrastructure/consent.repository.js';
import { RbacRepository } from './infrastructure/rbac.repository.js';
import {
  type NewChild,
  type ProfileUpdate,
  type UserContact,
  UserRepository,
  type UserWithAccess,
} from './infrastructure/user.repository.js';

const AVATAR_URL_TTL_SECONDS = 3600;

/** One recorded consent (who, which version, when, from where). */
export interface ConsentRecordEntry {
  readonly id: string;
  readonly subjectUserId: string;
  readonly grantedById: string;
  readonly version: string;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

/** The identity module's public API. Other modules use nothing else from it. */
@Injectable()
export class IdentityFacade implements ActorResolver {
  private readonly logger = new Logger(IdentityFacade.name);
  private readonly bootstrapSuperAdmins: ReadonlySet<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly rbac: RbacRepository,
    private readonly consents: ConsentRepository,
    private readonly audit: AuditFacade,
    @Inject(IDENTITY_PROVIDER) private readonly identityProvider: IdentityProvider,
    private readonly profileLinks: ProfileLinksRegistry,
    private readonly storage: StorageFacade,
    config: ConfigService<Env, true>,
  ) {
    this.bootstrapSuperAdmins = new Set(
      config
        .get('BOOTSTRAP_SUPER_ADMIN_EMAILS', { infer: true })
        .map((email) => email.toLowerCase()),
    );
  }

  /** Matches a verified token to its user, creating the user on first login. */
  async resolve(principal: Principal): Promise<Actor> {
    let user =
      (await this.users.findAccessByKeycloakId(principal.keycloakId)) ??
      (await this.provision(principal));
    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenError('account-disabled', 'This account is disabled.');
    }
    await this.syncEmail(principal, user);
    if (this.shouldBootstrapSuperAdmin(principal, user)) {
      user = await this.bootstrapSuperAdmin(user);
    }
    return { ...principal, userId: user.id, ...accessOf(grantsOf(user)) };
  }

  async getMe(userId: string): Promise<MeResponse> {
    const user = await this.users.findAccessById(userId);
    if (!user) {
      throw new NotFoundError('user-not-found', 'The user no longer exists.');
    }
    const access = accessOf(grantsOf(user));
    const [links, avatarUrl] = await Promise.all([
      this.profileLinks.forUser(user.id),
      this.avatarUrl(user.avatarFileId),
    ]);
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      phoneVerified: user.phoneVerifiedAt !== null,
      gender: user.gender,
      dateOfBirth: isoDate(user.dateOfBirth),
      country: user.country,
      city: user.city,
      timezone: user.timezone,
      preferredLanguage: user.preferredLanguage,
      accountType: user.accountType,
      roles: [...access.roles].sort(),
      permissions: [...access.permissions].sort(),
      onboarded: user.onboardedAt !== null || access.isStaff,
      studentProfileId: links.studentProfileId,
      avatarUrl,
      guardianConsent: links.guardianConsent,
    };
  }

  /** True when the user holds any staff role (staff accounts are managed under staff). */
  async isStaff(userId: string, tx?: Tx): Promise<boolean> {
    const user = await this.users.findAccessById(userId, tx);
    return user?.roles.some(({ role }) => role.kind === 'STAFF') ?? false;
  }

  /**
   * Sets the account status of these users, with the reason shown to staff.
   * With `from`, only users currently in one of those states change. Returns
   * how many changed.
   */
  async setStatus(
    userIds: readonly string[],
    status: UserStatus,
    reason: string | null,
    tx: Tx,
    from?: readonly UserStatus[],
  ): Promise<number> {
    if (userIds.length === 0) {
      return 0;
    }
    const { count } = await tx.user.updateMany({
      where: { id: { in: [...userIds] }, ...(from ? { status: { in: [...from] } } : {}) },
      data: {
        status,
        statusReason: status === 'ACTIVE' ? null : reason,
        statusChangedAt: new Date(),
      },
    });
    return count;
  }

  /**
   * Turns the Keycloak login on or off. Turning it off also ends every
   * session. The database status already refuses the account, so a Keycloak
   * failure is logged rather than undoing the change.
   */
  async setLoginEnabled(keycloakId: string | null, enabled: boolean): Promise<void> {
    if (!keycloakId) {
      return;
    }
    try {
      await this.identityProvider.setEnabled(keycloakId, enabled);
      if (!enabled) {
        await this.identityProvider.endSessions(keycloakId);
      }
    } catch (error) {
      this.logger.error({ err: error, keycloakId, enabled }, 'Could not update the Keycloak login');
    }
  }

  /** Consent types with a current (not withdrawn) record about the user. */
  async activeConsentTypes(userId: string): Promise<ReadonlySet<ConsentType>> {
    return new Set((await this.consents.activeBySubject(userId)).keys());
  }

  /** A short-lived link to the profile photo; null without one or while it is being checked. */
  async avatarUrl(fileId: string | null): Promise<string | null> {
    if (!fileId) {
      return null;
    }
    const [file] = await this.storage.findFiles([fileId]);
    if (!file) {
      return null;
    }
    return (await this.storage.signedUrls(file, AVATAR_URL_TTL_SECONDS))?.viewUrl ?? null;
  }

  findUser(userId: string, tx?: Tx): Promise<User | null> {
    return this.users.findById(userId, tx);
  }

  /** Idempotent. Audited when the role is new. */
  async grantRole(
    userId: string,
    roleKey: string,
    grantedById: string | null,
    tx: Tx,
  ): Promise<void> {
    const granted = await this.rbac.grantRole(userId, roleKey, grantedById, tx);
    if (granted) {
      await this.audit.record(
        {
          actorId: grantedById,
          action: 'role.granted',
          entityType: 'user',
          entityId: userId,
          metadata: { role: roleKey },
        },
        tx,
      );
    }
  }

  updateProfile(userId: string, update: ProfileUpdate, tx: Tx): Promise<void> {
    return this.users.updateProfile(userId, update, tx);
  }

  recordConsents(consents: readonly NewConsent[], tx: Tx): Promise<void> {
    return this.consents.record(consents, tx);
  }

  /** A user row without a login, for a child managed by a parent. */
  createChildUser(child: NewChild, tx: Tx): Promise<User> {
    return this.users.createChild(child, tx);
  }

  hasPermission(userId: string, permission: Permission): Promise<boolean> {
    return this.rbac.userHasPermission(userId, permission);
  }

  /** Active staff who hold a permission, for example finance staff for new payments. */
  usersWithPermission(permission: Permission): Promise<string[]> {
    return this.rbac.usersWithPermission(permission);
  }

  /**
   * IDs of users whose name, email or phone contains `term`, for staff search
   * boxes in other modules. Capped, newest first.
   */
  async findUserIdsMatching(term: string, limit = 200): Promise<string[]> {
    const value = term.trim();
    if (value.length < 2) {
      return [];
    }
    const rows = await this.prisma.user.findMany({
      where: {
        OR: [
          { fullName: { contains: value, mode: 'insensitive' } },
          { email: { contains: value.toLowerCase() } },
          { phone: { contains: value } },
        ],
      },
      select: { id: true },
      orderBy: { id: 'desc' },
      take: limit,
    });
    return rows.map((row) => row.id);
  }

  /**
   * Recorded consents of one type, newest first, for the staff agreements
   * register (PRD §18). `userIds` narrows to those people.
   */
  async listConsentRecords(query: {
    type: ConsentType;
    userIds?: readonly string[] | undefined;
    cursor?: string | undefined;
    limit: number;
  }): Promise<ConsentRecordEntry[]> {
    const rows = await this.prisma.consentRecord.findMany({
      where: {
        type: query.type,
        ...(query.userIds ? { subjectUserId: { in: [...query.userIds] } } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    return rows.map((row) => ({
      id: row.id,
      subjectUserId: row.subjectUserId,
      grantedById: row.grantedById,
      version: row.version,
      ipAddress: row.ipAddress,
      userAgent: row.userAgent,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
    }));
  }

  async findContacts(userIds: readonly string[]): Promise<ReadonlyMap<string, UserContact>> {
    const contacts = await this.users.findContacts(userIds);
    return new Map(contacts.map((contact) => [contact.id, contact]));
  }

  /**
   * People change their email in the Keycloak account console; keep the
   * stored copy in step so notices reach the new address. A clash with
   * another account is logged and left for support.
   */
  private async syncEmail(principal: Principal, user: UserWithAccess): Promise<void> {
    const email = principal.email?.toLowerCase() ?? null;
    if (!principal.emailVerified || !email || email === user.email) {
      return;
    }
    try {
      await this.users.setEmail(user.id, email);
      user.email = email;
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      this.logger.warn({ userId: user.id }, 'Keycloak email belongs to another account');
    }
  }

  private shouldBootstrapSuperAdmin(principal: Principal, user: UserWithAccess): boolean {
    return (
      principal.emailVerified &&
      principal.email !== null &&
      this.bootstrapSuperAdmins.has(principal.email) &&
      !user.roles.some((grant) => grant.role.key === Role.SuperAdmin)
    );
  }

  private async bootstrapSuperAdmin(user: UserWithAccess): Promise<UserWithAccess> {
    return this.prisma
      .$transaction(async (tx) => {
        await this.grantRole(user.id, Role.SuperAdmin, null, tx);
        if (user.accountType === null) {
          await this.users.updateProfile(
            user.id,
            { accountType: 'STAFF', onboardedAt: new Date() },
            tx,
          );
        }
        this.logger.warn(
          { userId: user.id },
          'Granted super_admin from BOOTSTRAP_SUPER_ADMIN_EMAILS',
        );
        const refreshed = await this.users.findAccessById(user.id, tx);
        return refreshed ?? user;
      })
      .then(async (refreshed) => {
        // The Keycloak `staff` role makes the login flow require OTP (PRD §28).
        if (user.keycloakId) {
          try {
            await this.identityProvider.assignRealmRole(user.keycloakId, 'staff');
          } catch (error) {
            this.logger.error(
              { err: error, userId: user.id },
              'Could not assign the staff realm role',
            );
          }
        }
        return refreshed;
      });
  }

  private async provision(principal: Principal): Promise<UserWithAccess> {
    try {
      return await this.users.createFromPrincipal(principal);
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      // A parallel request created the row first, or the email belongs to another user.
      const user = await this.users.findAccessByKeycloakId(principal.keycloakId);
      if (user) {
        return user;
      }
      throw new ConflictError('email-in-use', 'Another account already uses this email address.');
    }
  }
}

function grantsOf(user: UserWithAccess) {
  return user.roles.map(({ role }) => ({
    key: role.key,
    kind: role.kind,
    permissionKeys: role.permissions.map((permission) => permission.permissionKey),
  }));
}
