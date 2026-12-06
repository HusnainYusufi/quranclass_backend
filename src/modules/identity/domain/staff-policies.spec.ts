import { describe, expect, it } from 'vitest';
import { disableBlockers, type RoleChange, roleChangeBlockers } from './staff-policies.js';

const finance = {
  key: 'finance_manager',
  kind: 'STAFF' as const,
  permissions: ['payments.verify'],
};
const support = { key: 'support_agent', kind: 'STAFF' as const, permissions: ['support.handle'] };
const superAdmin = { key: 'super_admin', kind: 'STAFF' as const, permissions: [] };
const student = { key: 'student', kind: 'CUSTOMER' as const, permissions: [] };

const manager = {
  userId: 'manager',
  isSuperAdmin: false,
  permissions: new Set(['staff.manage', 'support.handle']),
};
const owner = { userId: 'owner', isSuperAdmin: true, permissions: new Set<string>() };

function change(overrides: Partial<RoleChange>): RoleChange {
  return {
    actor: manager,
    targetUserId: 'target',
    currentRoles: [],
    requestedRoles: [],
    activeSuperAdmins: 2,
    ...overrides,
  };
}

describe('roleChangeBlockers', () => {
  it('lets a staff manager grant roles within their own permissions', () => {
    expect(roleChangeBlockers(change({ requestedRoles: [support] }))).toEqual([]);
  });

  it('stops a staff manager from granting more power than they hold', () => {
    expect(roleChangeBlockers(change({ requestedRoles: [finance] }))).toEqual([
      'permission-escalation',
    ]);
  });

  it('keeps roles the target already had, even beyond the manager’s permissions', () => {
    expect(
      roleChangeBlockers(
        change({ currentRoles: ['finance_manager'], requestedRoles: [finance, support] }),
      ),
    ).toEqual([]);
  });

  it('reserves super_admin changes to super admins', () => {
    expect(roleChangeBlockers(change({ requestedRoles: [superAdmin] }))).toContain(
      'super-admin-required',
    );
    expect(roleChangeBlockers(change({ actor: owner, requestedRoles: [superAdmin] }))).toEqual([]);
  });

  it('never removes the last super admin', () => {
    expect(
      roleChangeBlockers(
        change({
          actor: owner,
          currentRoles: ['super_admin'],
          requestedRoles: [finance],
          activeSuperAdmins: 1,
        }),
      ),
    ).toEqual(['last-super-admin']);
  });

  it('refuses customer roles', () => {
    expect(roleChangeBlockers(change({ actor: owner, requestedRoles: [student] }))).toEqual([
      'customer-role-not-allowed',
    ]);
  });
});

describe('disableBlockers', () => {
  it('refuses self-disable and the last super admin', () => {
    expect(
      disableBlockers({
        actorUserId: 'a',
        targetUserId: 'a',
        targetIsSuperAdmin: true,
        activeSuperAdmins: 1,
      }),
    ).toEqual(['cannot-disable-self', 'last-super-admin']);
    expect(
      disableBlockers({
        actorUserId: 'a',
        targetUserId: 'b',
        targetIsSuperAdmin: false,
        activeSuperAdmins: 1,
      }),
    ).toEqual([]);
  });
});
