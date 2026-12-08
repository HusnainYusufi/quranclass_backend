import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../../common/auth/principal.js';
import type { OnboardingBody } from '../onboarding.contracts.js';
import { OnboardUseCase } from './onboard.use-case.js';

/** AC-01: sign-up completes only after the email (token) and the phone (OTP) are verified. */

const SETTINGS: Record<string, unknown> = {
  'students.adultAge': 18,
  'students.minSelfRegistrationAge': 13,
  'legal.termsVersion': 't1',
  'legal.privacyVersion': 'p1',
  'legal.monitoringVersion': 'm1',
};

const actor = { userId: 'u1', isStaff: false } as Actor;
const client = { ipAddress: null, userAgent: null };

function yearsAgo(years: number): Date {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date;
}

function setup(user: Partial<{ phoneVerifiedAt: Date | null; email: string | null }> = {}) {
  const identity = {
    findUser: vi.fn().mockResolvedValue({
      id: 'u1',
      onboardedAt: null,
      phoneVerifiedAt: new Date(),
      email: 'learner@example.com',
      ...user,
    }),
    updateProfile: vi.fn(),
    recordConsents: vi.fn(),
    grantRole: vi.fn(),
    getMe: vi.fn().mockResolvedValue({ id: 'u1' }),
  };
  const students = { createLearner: vi.fn(), ensureParent: vi.fn() };
  const prisma = { $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn({}) };
  const settings = { get: (key: string) => Promise.resolve(SETTINGS[key]) };
  const audit = { record: vi.fn() };
  const useCase = new OnboardUseCase(
    prisma as never,
    identity as never,
    students as never,
    settings as never,
    audit as never,
  );
  return { useCase, identity, students };
}

const learnerBody = (age: number, guardian = true): OnboardingBody =>
  ({
    accountType: 'STUDENT',
    dateOfBirth: yearsAgo(age),
    country: 'PK',
    preferredLanguage: 'en',
    timezone: 'Asia/Karachi',
    learner: { learningObjective: 'QAIDA', currentLevel: 'BEGINNER' },
    ...(guardian
      ? {
          guardian: {
            fullName: 'Ayesha Malik',
            email: 'guardian@example.com',
            phone: '+923001112233',
            relation: 'MOTHER',
          },
        }
      : {}),
  }) as unknown as OnboardingBody;

describe('OnboardUseCase', () => {
  it('refuses to finish sign-up before the phone is verified', async () => {
    const { useCase, identity } = setup({ phoneVerifiedAt: null });
    await expect(useCase.execute(actor, learnerBody(30, false), client)).rejects.toMatchObject({
      code: 'phone-not-verified',
    });
    expect(identity.updateProfile).not.toHaveBeenCalled();
  });

  it('refuses learners under the minimum self-registration age', async () => {
    const { useCase } = setup();
    await expect(useCase.execute(actor, learnerBody(10), client)).rejects.toMatchObject({
      code: 'below-minimum-age',
      details: { minimumAge: 13 },
    });
  });

  it('requires guardian details from a minor', async () => {
    const { useCase } = setup();
    await expect(useCase.execute(actor, learnerBody(15, false), client)).rejects.toMatchObject({
      code: 'guardian-required',
    });
  });

  it('refuses a minor naming themself as guardian', async () => {
    const { useCase } = setup({ email: 'guardian@example.com' });
    await expect(useCase.execute(actor, learnerBody(15), client)).rejects.toMatchObject({
      code: 'guardian-email-is-yours',
    });
  });

  it('creates a minor with their guardian once verified', async () => {
    const { useCase, students } = setup();
    await useCase.execute(actor, learnerBody(15), client);
    expect(students.createLearner).toHaveBeenCalledWith(
      'u1',
      expect.anything(),
      expect.objectContaining({ email: 'guardian@example.com' }),
      expect.anything(),
    );
  });

  it('creates an adult learner without a guardian', async () => {
    const { useCase, students } = setup();
    await useCase.execute(actor, learnerBody(30), client);
    expect(students.createLearner).toHaveBeenCalledWith(
      'u1',
      expect.anything(),
      undefined,
      expect.anything(),
    );
  });
});
