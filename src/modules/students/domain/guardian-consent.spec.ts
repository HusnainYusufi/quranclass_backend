import { describe, expect, it } from 'vitest';
import {
  attendanceBlock,
  bookingBlock,
  buildLinkToken,
  consentBlocks,
  type LearnerFacts,
  linkPayload,
  MAX_SENDS_PER_REQUEST,
  maskEmail,
  maskPhone,
  parseLinkToken,
  RESEND_COOLDOWN_MINUTES,
  resendBlock,
} from './guardian-consent.js';

const REQUEST_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const SIGNATURE = 'a'.repeat(64);

describe('guardian link tokens', () => {
  it('round-trips the request ID and signature', () => {
    const token = buildLinkToken(REQUEST_ID, SIGNATURE);
    expect(parseLinkToken(token)).toEqual({ requestId: REQUEST_ID, signature: SIGNATURE });
  });

  it('refuses malformed tokens', () => {
    expect(parseLinkToken('not-a-token')).toBeNull();
    expect(parseLinkToken(`${REQUEST_ID}.${'a'.repeat(63)}`)).toBeNull();
    expect(parseLinkToken(`${REQUEST_ID}.${'A'.repeat(64)}`)).toBeNull();
    expect(parseLinkToken(`${REQUEST_ID}.${SIGNATURE}.extra`)).toBeNull();
  });

  it('signs the expiry, so a resent link replaces older ones', () => {
    const first = linkPayload(REQUEST_ID, new Date('2026-12-10T00:00:00Z'));
    const second = linkPayload(REQUEST_ID, new Date('2026-12-11T00:00:00Z'));
    expect(first).not.toEqual(second);
    expect(first.startsWith(`${REQUEST_ID}:`)).toBe(true);
  });
});

describe('masking', () => {
  it('keeps the first letter and the domain of an email', () => {
    expect(maskEmail('ayesha@example.com')).toBe('a***@example.com');
    expect(maskEmail('@example.com')).toBe('***');
    expect(maskEmail(null)).toBeNull();
  });

  it('keeps the country code and last four digits of a phone', () => {
    expect(maskPhone('+923001234567')).toBe('+92******4567');
    expect(maskPhone('+12345')).toBe('***');
    expect(maskPhone(null)).toBeNull();
  });
});

describe('resendBlock', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  it('allows a resend after the cooldown', () => {
    expect(
      resendBlock({ sentCount: 1, lastSentAt: minutesAgo(RESEND_COOLDOWN_MINUTES) }, now),
    ).toBeNull();
    expect(resendBlock({ sentCount: 1, lastSentAt: null }, now)).toBeNull();
  });

  it('asks the learner to wait during the cooldown', () => {
    const lastSentAt = minutesAgo(3);
    expect(resendBlock({ sentCount: 1, lastSentAt }, now)).toEqual({
      code: 'too-soon',
      retryAt: new Date(lastSentAt.getTime() + RESEND_COOLDOWN_MINUTES * 60_000),
    });
  });

  it('stops after the maximum number of links', () => {
    expect(
      resendBlock({ sentCount: MAX_SENDS_PER_REQUEST, lastSentAt: minutesAgo(60) }, now),
    ).toEqual({ code: 'limit' });
  });
});

describe('learner blocks', () => {
  const ADULT_AGE = 18;
  const learner = (overrides: Partial<LearnerFacts> = {}): LearnerFacts => ({
    userId: 'learner',
    hasLogin: true,
    userStatus: 'ACTIVE',
    archived: false,
    consent: 'NOT_REQUIRED',
    age: 25,
    ...overrides,
  });

  it('treats PENDING and DECLINED as blocking', () => {
    expect(consentBlocks('PENDING')).toBe(true);
    expect(consentBlocks('DECLINED')).toBe(true);
    expect(consentBlocks('GRANTED')).toBe(false);
    expect(consentBlocks('NOT_REQUIRED')).toBe(false);
  });

  it('lets an adult book and attend', () => {
    expect(bookingBlock(learner(), 'learner', ADULT_AGE)).toBeNull();
    expect(attendanceBlock(learner(), ADULT_AGE)).toBeNull();
  });

  it('refuses inactive and archived learners first', () => {
    expect(attendanceBlock(learner({ userStatus: 'SUSPENDED' }), ADULT_AGE)).toBe(
      'learner-inactive',
    );
    expect(attendanceBlock(learner({ archived: true, hasLogin: false }), ADULT_AGE)).toBe(
      'learner-archived',
    );
  });

  it('needs a confirmed guardian for a minor', () => {
    const minor = learner({ age: 14, consent: 'PENDING' });
    expect(attendanceBlock(minor, ADULT_AGE)).toBe('guardian-consent-required');
    expect(bookingBlock(minor, 'guardian', ADULT_AGE)).toBe('guardian-consent-required');
    expect(attendanceBlock({ ...minor, consent: 'DECLINED' }, ADULT_AGE)).toBe(
      'guardian-consent-required',
    );
  });

  it('lets a confirmed minor attend, but only their guardian books', () => {
    const minor = learner({ age: 14, consent: 'GRANTED' });
    expect(attendanceBlock(minor, ADULT_AGE)).toBeNull();
    expect(bookingBlock(minor, 'learner', ADULT_AGE)).toBe('guardian-must-book');
    expect(bookingBlock(minor, 'guardian', ADULT_AGE)).toBeNull();
  });

  it('lets a parent book for a child without a login', () => {
    const child = learner({ userId: 'child', hasLogin: false, age: 8, consent: 'GRANTED' });
    expect(bookingBlock(child, 'parent', ADULT_AGE)).toBeNull();
  });

  it('treats an unknown age as an adult (legacy rows)', () => {
    expect(
      bookingBlock(learner({ age: null, consent: 'PENDING' }), 'learner', ADULT_AGE),
    ).toBeNull();
  });
});
