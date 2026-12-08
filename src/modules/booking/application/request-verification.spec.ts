import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../../common/auth/principal.js';
import { ForbiddenError } from '../../../common/errors/domain-error.js';
import type { CreateBookingBody } from '../booking.contracts.js';
import { RequestUseCases } from './request.use-cases.js';

/**
 * AC-01 and PRD §3, §28: a booking needs a learner who may book (guardian rules)
 * and a payer with a verified phone. Only the collaborators these checks use
 * are provided; the rest of the request flow is covered by e2e-product.
 */

const actor = { userId: 'payer', isStaff: false } as Actor;
const body = { teacherId: 't1', specialization: 'TAJWEED' } as unknown as CreateBookingBody;

function setup(options: { phoneVerifiedAt: Date | null; block?: Error }) {
  const useCases = Object.create(RequestUseCases.prototype) as RequestUseCases;
  const students = {
    assertCanBook: vi.fn(() => (options.block ? Promise.reject(options.block) : Promise.resolve())),
  };
  const identity = {
    findUser: vi.fn().mockResolvedValue({ id: 'payer', phoneVerifiedAt: options.phoneVerifiedAt }),
  };
  const pricing = {
    offer: vi.fn().mockResolvedValue({
      learner: { id: 's1', userId: 'payer' },
      teacher: { userId: 'teacher', specializations: ['TAJWEED'] },
      pkg: { type: 'SINGLE' },
      quote: { durationMinutes: 30 },
    }),
  };
  // Stop right after the checks under test.
  const settings = { get: vi.fn().mockRejectedValue(new Error('past the checks')) };
  Object.assign(useCases, { students, identity, pricing, settings });
  return { useCases, students };
}

describe('RequestUseCases.create checks', () => {
  it('refuses a payer whose phone is not verified', async () => {
    const { useCases } = setup({ phoneVerifiedAt: null });
    await expect(useCases.create(actor, body)).rejects.toMatchObject({
      code: 'phone-not-verified',
    });
  });

  it('applies the learner guardian rules before anything else', async () => {
    const block = new ForbiddenError('guardian-must-book', 'Your guardian books for you.');
    const { useCases, students } = setup({ phoneVerifiedAt: new Date(), block });
    await expect(useCases.create(actor, body)).rejects.toBe(block);
    expect(students.assertCanBook).toHaveBeenCalledWith(actor, 's1');
  });

  it('lets a verified payer continue', async () => {
    const { useCases } = setup({ phoneVerifiedAt: new Date() });
    await expect(useCases.create(actor, body)).rejects.toThrow('past the checks');
  });
});
