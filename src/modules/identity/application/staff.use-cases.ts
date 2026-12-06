import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Role } from '../../../common/auth/role.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { UserStatus } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import {
  type ActorFacts,
  disableBlockers,
  type RoleFacts,
  roleChangeBlockers,
} from '../domain/staff-policies.js';
import {
  type RoleWithDetails,
  StaffRepository,
  type UserWithRoles,
} from '../infrastructure/staff.repository.js';
import type {
  InviteResultView,
  InviteStaffBody,
  SetStaffRolesBody,
  StaffMemberView,
  StaffDirectoryEntry,
  StaffQuery,
} from '../staff.contracts.js';
import {
  IDENTITY_PROVIDER,
  type IdentityProvider,
  type RequiredAction,
} from './identity-provider.js';
import { toStaffMember } from './staff-views.js';

/** Staff onboard with a verified email, a password and an authenticator app (PRD §28). */
const STAFF_SETUP_ACTIONS: readonly RequiredAction[] = [
  'VERIFY_EMAIL',
  'UPDATE_PASSWORD',
  'CONFIGURE_TOTP',
];

export function actorFacts(actor: Actor): ActorFacts {
  return {
    userId: actor.userId,
    isSuperAdmin: actor.roles.has(Role.SuperAdmin),
    permissions: actor.permissions,
  };
}

/** Maps policy blockers to one domain error carrying all of them. */
export function refuse(blockers: readonly string[]): never {
  const details = { blockers };
  if (blockers.includes('customer-role-not-allowed')) {
    throw new InvalidInputError(
      'customer-role-not-allowed',
      'Customer roles are granted by workflows.',
      details,
    );
  }
  if (blockers.includes('last-super-admin')) {
    throw new ConflictError(
      'last-super-admin',
      'The platform needs at least one super admin.',
      details,
    );
  }
  if (blockers.includes('cannot-disable-self')) {
    throw new InvalidStateError(
      'cannot-disable-self',
      'You cannot disable your own account.',
      details,
    );
  }
  if (blockers.includes('super-admin-required')) {
    throw new ForbiddenError(
      'super-admin-required',
      'Only a super admin can change super admin access.',
      details,
    );
  }
  throw new ForbiddenError(
    'permission-escalation',
    'You cannot grant permissions you do not hold yourself.',
    details,
  );
}

/** Staff accounts: invite, roles, enable and disable (PRD §3, §28). */
@Injectable()
export class StaffUseCases {
  private readonly logger = new Logger(StaffUseCases.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly staff: StaffRepository,
    private readonly audit: AuditFacade,
    @Inject(IDENTITY_PROVIDER) private readonly idp: IdentityProvider,
  ) {}

  async list(query: StaffQuery): Promise<Page<StaffMemberView>> {
    const rows = await this.staff.listStaff(query);
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toStaffMember), nextCursor: page.nextCursor };
  }

  /** Active staff for pickers: names and emails only, no roles or status. */
  async directory(query: StaffQuery): Promise<Page<StaffDirectoryEntry>> {
    const rows = await this.staff.listStaff({ ...query, activeOnly: true });
    const page = toPage(rows, query.limit);
    return {
      items: page.items.map((user) => ({
        id: user.id,
        fullName: user.fullName,
        email: user.email,
      })),
      nextCursor: page.nextCursor,
    };
  }

  async get(userId: string): Promise<StaffMemberView> {
    return toStaffMember(await this.loadStaff(userId));
  }

  /**
   * Creates the Keycloak login (with OTP setup required), the local account
   * and its roles, then emails the setup link. A failed database write
   * deletes the login again.
   */
  async invite(actor: Actor, body: InviteStaffBody): Promise<InviteResultView> {
    const roles = await this.requireRoles(body.roles);
    const blockers = roleChangeBlockers({
      actor: actorFacts(actor),
      targetUserId: '',
      currentRoles: [],
      requestedRoles: roles.map(roleFacts),
      activeSuperAdmins: await this.staff.countActiveSuperAdmins(),
    });
    if (blockers.length > 0) {
      refuse(blockers);
    }
    if (await this.staff.emailInUse(body.email)) {
      throw new ConflictError('email-in-use', 'An account with this email already exists.');
    }

    const login = await this.idp.createUser({
      email: body.email,
      fullName: body.fullName,
      requiredActions: STAFF_SETUP_ACTIONS,
    });
    let userId: string;
    try {
      await this.idp.assignRealmRole(login.id, 'staff');
      userId = await this.prisma.$transaction(async (tx) => {
        const user = await this.staff.createStaffUser(
          { keycloakId: login.id, email: body.email, fullName: body.fullName },
          tx,
        );
        await this.staff.replaceStaffRoles(
          user.id,
          roles.map((role) => role.id),
          actor.userId,
          tx,
        );
        await this.record(actor, 'staff.invited', user.id, tx, {
          email: body.email,
          roles: roles.map((role) => role.key),
        });
        return user.id;
      });
    } catch (error) {
      await this.idp.deleteUser(login.id).catch((cleanupError: unknown) => {
        this.logger.error(
          { err: cleanupError, keycloakId: login.id },
          'Could not remove orphan login',
        );
      });
      throw error;
    }

    const setupEmailSent = await this.sendSetupEmail(login.id);
    return { ...toStaffMember(await this.loadStaff(userId)), setupEmailSent };
  }

  async resendInvite(actor: Actor, userId: string): Promise<{ setupEmailSent: boolean }> {
    const user = await this.loadStaff(userId);
    if (!user.keycloakId) {
      throw new InvalidStateError('no-login', 'This account has no login.');
    }
    const setupEmailSent = await this.sendSetupEmail(user.keycloakId);
    await this.record(actor, 'staff.invite_resent', userId, this.prisma, { setupEmailSent });
    return { setupEmailSent };
  }

  /** Replaces the user's staff roles and keeps Keycloak's `staff` role (OTP) in step. */
  async setRoles(actor: Actor, userId: string, body: SetStaffRolesBody): Promise<StaffMemberView> {
    const requested = await this.requireRoles(body.roles);
    const target = await this.loadStaff(userId);
    if (requested.length > 0 && target.keycloakId) {
      // Grant MFA before power: the realm role is added before the database change.
      await this.idp.assignRealmRole(target.keycloakId, 'staff');
    }
    const before = staffRoleKeys(target);
    await this.prisma.$transaction(async (tx) => {
      await this.staff.lockStaffChanges(tx);
      const current = await this.staff.findUser(userId, tx);
      const currentRoles = current ? staffRoleKeys(current) : [];
      const blockers = roleChangeBlockers({
        actor: actorFacts(actor),
        targetUserId: userId,
        currentRoles,
        requestedRoles: requested.map(roleFacts),
        activeSuperAdmins: await this.staff.countActiveSuperAdmins(tx),
      });
      if (blockers.length > 0) {
        refuse(blockers);
      }
      await this.staff.replaceStaffRoles(
        userId,
        requested.map((role) => role.id),
        actor.userId,
        tx,
      );
      await this.record(actor, 'staff.roles_changed', userId, tx, {
        before: currentRoles,
        after: requested.map((role) => role.key),
      });
    });
    if (requested.length === 0 && before.length > 0 && target.keycloakId) {
      await this.idp.removeRealmRole(target.keycloakId, 'staff');
    }
    return this.get(userId);
  }

  async disable(actor: Actor, userId: string, reason: string): Promise<StaffMemberView> {
    return this.changeStatus(actor, userId, 'ACTIVE', 'SUSPENDED', reason);
  }

  async enable(actor: Actor, userId: string, reason: string): Promise<StaffMemberView> {
    return this.changeStatus(actor, userId, 'SUSPENDED', 'ACTIVE', reason);
  }

  private async changeStatus(
    actor: Actor,
    userId: string,
    from: UserStatus,
    to: UserStatus,
    reason: string,
  ): Promise<StaffMemberView> {
    const target = await this.loadStaff(userId);
    if (target.status !== from) {
      throw new InvalidStateError(
        'staff-status-unchanged',
        `The account is not ${from.toLowerCase()}.`,
        {
          status: target.status,
        },
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await this.staff.lockStaffChanges(tx);
      if (to !== 'ACTIVE') {
        const blockers = disableBlockers({
          actorUserId: actor.userId,
          targetUserId: userId,
          targetIsSuperAdmin: staffRoleKeys(target).includes(Role.SuperAdmin),
          activeSuperAdmins: await this.staff.countActiveSuperAdmins(tx),
        });
        if (blockers.length > 0) {
          refuse(blockers);
        }
      }
      if (!(await this.staff.setStatus(userId, from, to, tx))) {
        throw new ConflictError(
          'staff-changed',
          'The account changed meanwhile. Reload and try again.',
        );
      }
      await this.record(actor, to === 'ACTIVE' ? 'staff.enabled' : 'staff.disabled', userId, tx, {
        reason,
      });
    });
    if (target.keycloakId) {
      await this.idp.setEnabled(target.keycloakId, to === 'ACTIVE');
    }
    return this.get(userId);
  }

  private async sendSetupEmail(keycloakId: string): Promise<boolean> {
    try {
      await this.idp.sendRequiredActionsEmail(keycloakId, STAFF_SETUP_ACTIONS);
      return true;
    } catch (error) {
      this.logger.warn({ err: error, keycloakId }, 'Staff setup email failed');
      return false;
    }
  }

  private async requireRoles(keys: readonly string[]): Promise<RoleWithDetails[]> {
    const unique = [...new Set(keys)];
    const roles = await this.staff.rolesByKeys(unique);
    const found = new Set(roles.map((role) => role.key));
    const missing = unique.filter((key) => !found.has(key));
    if (missing.length > 0) {
      throw new InvalidInputError('role-not-found', 'Some roles do not exist.', { missing });
    }
    if (roles.some((role) => role.kind !== 'STAFF')) {
      refuse(['customer-role-not-allowed']);
    }
    return roles;
  }

  private async loadStaff(userId: string): Promise<UserWithRoles> {
    const user = await this.staff.findUser(userId);
    const isStaff =
      user &&
      (user.accountType === 'STAFF' || user.roles.some(({ role }) => role.kind === 'STAFF'));
    if (!user || !isStaff) {
      throw new NotFoundError('staff-not-found', 'The staff member does not exist.');
    }
    return user;
  }

  private record(
    actor: Actor,
    action: string,
    userId: string,
    tx: Tx,
    metadata: Record<string, string | boolean | string[]>,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'user', entityId: userId, metadata },
      tx,
    );
  }
}

function roleFacts(role: RoleWithDetails): RoleFacts {
  return {
    key: role.key,
    kind: role.kind,
    permissions: role.permissions.map((permission) => permission.permissionKey),
  };
}

function staffRoleKeys(user: UserWithRoles): string[] {
  return user.roles.filter(({ role }) => role.kind === 'STAFF').map(({ role }) => role.key);
}
