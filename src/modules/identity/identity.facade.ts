import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Permission } from '../../common/auth/permissions.js';
import type { Actor, ActorResolver, Principal } from '../../common/auth/principal.js';
import { Role } from '../../common/auth/role.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/domain-error.js';
import type { Env } from '../../config/env.js';
import { UserStatus, type User } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../audit/index.js';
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
    const links = await this.profileLinks.forUser(user.id);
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
    };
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

  async findContacts(userIds: readonly string[]): Promise<ReadonlyMap<string, UserContact>> {
    const contacts = await this.users.findContacts(userIds);
    return new Map(contacts.map((contact) => [contact.id, contact]));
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
