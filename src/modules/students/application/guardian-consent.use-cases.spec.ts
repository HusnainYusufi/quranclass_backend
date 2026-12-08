import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../../common/auth/principal.js';
import { GuardianConsentUseCases } from './guardian-consent.use-cases.js';

/**
 * A staff account must not confirm a guardian request: confirming grants the
 * PARENT role and links the account to a minor's data. Only the collaborators
 * the check uses are provided; the test stops right after it.
 */

const client = { ipAddress: null, userAgent: null };
const pastTheCheck = new Error('past the check');

function setup() {
  const useCases = Object.create(GuardianConsentUseCases.prototype) as GuardianConsentUseCases;
  const prisma = {
    guardianConsentRequest: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'req-1',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 86_400_000),
        guardianId: 'g1',
        studentId: 's1',
        student: { userId: 'u-learner', user: { id: 'u-learner', fullName: 'Learner' } },
      }),
    },
    guardianStudent: { findUnique: vi.fn().mockResolvedValue(null) },
  };
  const identity = {
    findUser: vi.fn().mockResolvedValue({ id: 'u-actor', email: 'parent@example.com' }),
    grantRole: vi.fn(),
  };
  const settings = { get: vi.fn().mockRejectedValue(pastTheCheck) };
  Object.assign(useCases, { prisma, identity, settings });
  return { useCases, identity };
}

function actor(isStaff: boolean): Actor {
  return { userId: 'u-actor', isStaff } as Actor;
}

describe('GuardianConsentUseCases.confirm', () => {
  it('refuses a staff account', async () => {
    const { useCases, identity } = setup();
    await expect(useCases.confirmById(actor(true), 'req-1', client)).rejects.toMatchObject({
      kind: 'forbidden',
      code: 'staff-cannot-be-guardian',
    });
    expect(identity.grantRole).not.toHaveBeenCalled();
  });

  it('lets a personal account continue', async () => {
    const { useCases } = setup();
    await expect(useCases.confirmById(actor(false), 'req-1', client)).rejects.toBe(pastTheCheck);
  });
});
