import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { User, UserStatus } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import {
  type AdminUserDetailView,
  type ConsentOverview,
  ConsentsUseCases,
  IdentityFacade,
  ProfileLinksRegistry,
  RolesUseCases,
} from '../../identity/index.js';
import { CLOSED_WITH_GUARDIAN, type FamilyView, StudentsFacade } from '../../students/index.js';
import type {
  AccountStatusActionBody,
  AdminUpdateUserBody,
  CloseAccountBody,
  ClosureCheckView,
} from '../accounts.contracts.js';
import {
  ACCOUNT_TRANSITIONS,
  canTransition,
  type ClosureBlocker,
  closureBlockers,
  type StaffAccountAction,
} from '../domain/closure.js';

/**
 * Account lifecycle for students, parents and children (PRD §5, §20, §28):
 * closing one's own account, and staff suspend, reactivate, deactivate and
 * corrections. Staff accounts are managed under Staff; Ustads through the
 * Ustad lifecycle, which also reassigns their students.
 */
@Injectable()
export class AccountsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
    private readonly students: StudentsFacade,
    private readonly profileLinks: ProfileLinksRegistry,
    private readonly roles: RolesUseCases,
    private readonly consents: ConsentsUseCases,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  /** `GET /me/account/closure`: whether the caller can close their account now, and what closes with it. */
  closureCheck(actor: Actor): Promise<ClosureCheckView> {
    return this.check(actor.userId);
  }

  /**
   * `POST /me/account/closure`: deactivates the account and ends its sessions.
   * Children without a login whom only this person guards close with it; other
   * guardian links are removed. Data is kept, not erased: erasure requests go
   * through support.
   */
  async close(actor: Actor, body: CloseAccountBody): Promise<void> {
    const user = await this.requireUser(actor.userId);
    const blockers = await this.blockers(user.id);
    if (blockers.length > 0) {
      refuseClosure(blockers);
    }
    const reason = body.reason?.trim() || null;
    await this.prisma.$transaction((tx) =>
      this.closeAccount(user, actor.userId, reason, false, tx),
    );
    // Children closed with the account have no login of their own.
    await this.identity.setLoginEnabled(user.keycloakId, false);
  }

  /** `GET /admin/users/:id/closure`: what blocks deactivation, and which children close with it. */
  async adminClosureCheck(userId: string): Promise<ClosureCheckView> {
    await this.requireUser(userId);
    return this.check(userId);
  }

  async suspend(
    actor: Actor,
    userId: string,
    body: AccountStatusActionBody,
  ): Promise<AdminUserDetailView> {
    const user = await this.requireManageable(actor, userId, 'suspend');
    await this.prisma.$transaction(async (tx) => {
      await this.transition(user, 'suspend', body.reason, tx);
      await this.record(actor, 'account.suspended', user.id, { reason: body.reason }, tx);
      await this.publish(tx, user.id, 'SUSPENDED', user.status, true, actor.userId);
    });
    await this.identity.setLoginEnabled(user.keycloakId, false);
    return this.roles.getUser(user.id);
  }

  async reactivate(
    actor: Actor,
    userId: string,
    body: AccountStatusActionBody,
  ): Promise<AdminUserDetailView> {
    const user = await this.requireManageable(actor, userId, 'reactivate');
    await this.prisma.$transaction(async (tx) => {
      await this.transition(user, 'reactivate', null, tx);
      await this.record(
        actor,
        'account.reactivated',
        user.id,
        { reason: body.reason, previous: user.status },
        tx,
      );
      await this.publish(tx, user.id, 'ACTIVE', user.status, true, actor.userId);
    });
    await this.identity.setLoginEnabled(user.keycloakId, true);
    return this.roles.getUser(user.id);
  }

  /** Staff close an account for good, with the same rules and effects as closing it oneself. */
  async deactivate(
    actor: Actor,
    userId: string,
    body: AccountStatusActionBody,
  ): Promise<AdminUserDetailView> {
    const user = await this.requireManageable(actor, userId, 'deactivate');
    const blockers = await this.blockers(user.id);
    if (blockers.length > 0) {
      refuseClosure(blockers);
    }
    await this.prisma.$transaction((tx) =>
      this.closeAccount(user, actor.userId, body.reason, true, tx),
    );
    await this.identity.setLoginEnabled(user.keycloakId, false);
    return this.roles.getUser(user.id);
  }

  /** `PATCH /admin/users/:id`: corrections support makes for a customer. */
  async update(
    actor: Actor,
    userId: string,
    body: AdminUpdateUserBody,
  ): Promise<AdminUserDetailView> {
    await this.requireManageable(actor, userId, null);
    await this.prisma.$transaction(async (tx) => {
      await this.identity.updateProfile(userId, body, tx);
      if (body.dateOfBirth) {
        await this.students.reassessGuardianRequirement(userId, tx);
      }
      await this.record(actor, 'account.updated', userId, { fields: Object.keys(body) }, tx);
    });
    return this.roles.getUser(userId);
  }

  async family(userId: string): Promise<FamilyView> {
    await this.requireUser(userId);
    return this.students.familyOf(userId);
  }

  async consentsOf(userId: string): Promise<ConsentOverview> {
    await this.requireUser(userId);
    return this.consents.overviewFor(userId);
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async check(userId: string): Promise<ClosureCheckView> {
    const [blockers, children] = await Promise.all([
      this.blockers(userId),
      this.students.soleGuardedChildren(userId),
    ]);
    return {
      allowed: blockers.length === 0,
      blockers,
      childrenToDeactivate: children.map(({ userId: id, fullName }) => ({ userId: id, fullName })),
    };
  }

  private async blockers(userId: string): Promise<ClosureBlocker[]> {
    const [isStaff, links, openBookings] = await Promise.all([
      this.identity.isStaff(userId),
      this.profileLinks.forUser(userId),
      this.students.openBookingCountForUser(userId),
    ]);
    return closureBlockers({ isStaff, isUstad: links.teacherProfileId !== null, openBookings });
  }

  /** Deactivates the user and the children without a login who close with them. */
  private async closeAccount(
    user: User,
    actorId: string,
    reason: string | null,
    byStaff: boolean,
    tx: Tx,
  ): Promise<void> {
    await this.transition(user, 'deactivate', reason, tx);
    const children = await this.students.releaseGuardianships(user.id, tx);
    await this.identity.setStatus(
      children.map((child) => child.userId),
      'DEACTIVATED',
      CLOSED_WITH_GUARDIAN,
      tx,
      ['ACTIVE', 'SUSPENDED'],
    );
    await this.record(
      { userId: actorId },
      byStaff ? 'account.deactivated' : 'account.closed',
      user.id,
      {
        ...(reason ? { reason } : {}),
        previous: user.status,
        childrenDeactivated: children.map((child) => child.userId),
      },
      tx,
    );
    await this.publish(tx, user.id, 'DEACTIVATED', user.status, byStaff, actorId);
  }

  /** Changes the status only if it is still what the caller read; refuses a concurrent change. */
  private async transition(
    user: User,
    action: StaffAccountAction,
    reason: string | null,
    tx: Tx,
  ): Promise<void> {
    const { from, to } = ACCOUNT_TRANSITIONS[action];
    const changed = await this.identity.setStatus([user.id], to, reason, tx, from);
    if (changed === 0) {
      throw new ConflictError(
        'account-changed',
        'The account changed meanwhile. Reload and try again.',
      );
    }
  }

  private async requireUser(userId: string): Promise<User> {
    const user = await this.identity.findUser(userId);
    if (!user) {
      throw new NotFoundError('user-not-found', 'The user does not exist.');
    }
    return user;
  }

  /** Loads a customer account staff may act on, refusing staff, Ustads and oneself. */
  private async requireManageable(
    actor: Actor,
    userId: string,
    action: StaffAccountAction | null,
  ): Promise<User> {
    if (userId === actor.userId) {
      throw new ForbiddenError(
        'account-is-yours',
        'Manage your own account from Settings, not the admin console.',
      );
    }
    const user = await this.requireUser(userId);
    const [isStaff, links] = await Promise.all([
      this.identity.isStaff(userId),
      this.profileLinks.forUser(userId),
    ]);
    if (isStaff) {
      throw new ForbiddenError('account-is-staff', 'Staff accounts are managed under Staff.');
    }
    if (links.teacherProfileId) {
      throw new ForbiddenError(
        'account-is-ustad',
        'Ustad accounts are suspended or deactivated from the Ustad’s profile.',
      );
    }
    if (action && !canTransition(action, user.status)) {
      throw new InvalidStateError(
        action === 'reactivate' ? 'account-already-active' : 'account-status-unchanged',
        action === 'reactivate'
          ? 'The account is already active.'
          : `The account cannot be ${action === 'suspend' ? 'suspended' : 'deactivated'} while ${user.status.toLowerCase()}.`,
        { status: user.status },
      );
    }
    return user;
  }

  private record(
    actor: Pick<Actor, 'userId'>,
    action: string,
    userId: string,
    metadata: Record<string, string | string[]>,
    tx: Tx,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'user', entityId: userId, metadata },
      tx,
    );
  }

  private publish(
    tx: Tx,
    userId: string,
    status: UserStatus,
    previous: UserStatus,
    byStaff: boolean,
    actorId: string,
  ): Promise<void> {
    return this.events.publish(tx, 'account.status_changed', {
      userId,
      status,
      previous,
      byStaff,
      actorId,
    });
  }
}

function refuseClosure(blockers: readonly ClosureBlocker[]): never {
  throw new ConflictError(
    'account-closure-blocked',
    'The account cannot be closed yet. Resolve the listed items first.',
    { blockers: blockers.map(({ code, count }) => ({ code, count })) },
  );
}
