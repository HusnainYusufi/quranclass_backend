import { describe, expect, it, vi } from 'vitest';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { InvoiceService } from './invoice.service.js';

/** Staff read others' invoices only under the staff MFA rule the guard applies. */

const pastTheCheck = new Error('past the check');

function service(staffMfaRequired: boolean) {
  const invoices = Object.create(InvoiceService.prototype) as InvoiceService;
  const prisma = {
    invoice: { findUnique: vi.fn().mockResolvedValue({ id: 'i1', payerId: 'u-payer' }) },
  };
  // Stop right after the access check.
  Object.assign(invoices, {
    prisma,
    staffMfaRequired,
    teacherNames: vi.fn().mockRejectedValue(pastTheCheck),
  });
  return invoices;
}

const staff = (mfa: boolean) =>
  ({
    userId: 'u-staff',
    mfa,
    permissions: new Set([Permission.PaymentsVerify]),
  }) as unknown as Actor;

describe('InvoiceService.getForActor', () => {
  it('lets finance staff with MFA read another payer’s invoice', async () => {
    await expect(service(true).getForActor(staff(true), 'i1')).rejects.toBe(pastTheCheck);
  });

  it('answers 404 to finance staff who signed in without MFA when MFA is required', async () => {
    await expect(service(true).getForActor(staff(false), 'i1')).rejects.toMatchObject({
      code: 'invoice-not-found',
    });
  });
});
