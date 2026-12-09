import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import type { Env } from '../../../config/env.js';
import type { StudentsFacade } from '../../students/index.js';
import type { TeachersFacade } from '../../teachers/index.js';
import { BookingParties } from './parties.js';

/** Staff see a booking as STAFF only under the staff MFA rule the guard applies. */

const refs = { payerId: 'u-payer', studentId: 's1', teacherId: 't1' };

function parties(staffMfaRequired: boolean) {
  const teachers = { findByUserId: vi.fn().mockResolvedValue(null) };
  const students = { canActFor: vi.fn().mockResolvedValue(false) };
  const config = { get: vi.fn(() => staffMfaRequired) };
  return new BookingParties(
    teachers as unknown as TeachersFacade,
    students as unknown as StudentsFacade,
    config as unknown as ConfigService<Env, true>,
  );
}

const staff = (mfa: boolean) =>
  ({
    userId: 'u-staff',
    mfa,
    permissions: new Set([Permission.BookingsManage]),
  }) as unknown as Actor;

describe('BookingParties.roleIn', () => {
  it('treats bookings.manage with MFA as STAFF', async () => {
    await expect(parties(true).roleIn(staff(true), refs)).resolves.toBe('STAFF');
  });

  it('gives no role to staff who signed in without MFA when MFA is required', async () => {
    await expect(parties(true).roleIn(staff(false), refs)).resolves.toBeNull();
  });

  it('keeps the payer a party without MFA', async () => {
    const payer = { userId: 'u-payer', mfa: false, permissions: new Set() } as unknown as Actor;
    await expect(parties(true).roleIn(payer, refs)).resolves.toBe('PAYER');
  });
});
