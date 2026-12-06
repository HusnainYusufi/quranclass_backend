import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS } from '../../../common/auth/permissions.js';
import { accessOf } from './access.js';

describe('accessOf', () => {
  it('unions permissions of staff roles and ignores unknown keys', () => {
    const access = accessOf([
      {
        key: 'finance_manager',
        kind: 'STAFF',
        permissionKeys: ['payments.verify', 'not.a.permission'],
      },
      { key: 'moderator', kind: 'STAFF', permissionKeys: ['classes.monitor'] },
    ]);
    expect([...access.permissions].sort()).toEqual(['classes.monitor', 'payments.verify']);
    expect(access.isStaff).toBe(true);
  });

  it('gives super admins every permission without rows', () => {
    const access = accessOf([{ key: 'super_admin', kind: 'STAFF', permissionKeys: [] }]);
    expect(access.permissions.size).toBe(ALL_PERMISSIONS.length);
  });

  it('gives customers no permissions', () => {
    const access = accessOf([{ key: 'student', kind: 'CUSTOMER', permissionKeys: [] }]);
    expect(access.permissions.size).toBe(0);
    expect(access.isStaff).toBe(false);
    expect(access.roles.has('student')).toBe(true);
  });
});
