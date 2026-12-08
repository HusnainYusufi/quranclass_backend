import { describe, expect, it } from 'vitest';
import { Permission } from './permissions.js';
import type { Actor } from './principal.js';
import { hasStaffPermission } from './staff-access.js';

const staff = (mfa: boolean) =>
  ({ mfa, permissions: new Set([Permission.BookingsManage]) }) as unknown as Actor;

describe('hasStaffPermission', () => {
  it('needs one of the permissions', () => {
    expect(hasStaffPermission(staff(true), true, Permission.BookingsManage)).toBe(true);
    expect(hasStaffPermission(staff(true), true, Permission.PaymentsVerify)).toBe(false);
  });

  it('refuses a login without a second factor when staff MFA is required', () => {
    expect(hasStaffPermission(staff(false), true, Permission.BookingsManage)).toBe(false);
    expect(hasStaffPermission(staff(false), false, Permission.BookingsManage)).toBe(true);
  });
});
