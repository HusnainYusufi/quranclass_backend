import type { GuardianConsentStatus, UserStatus } from '../../../generated/prisma/enums.js';

/**
 * Guardian confirmation rules for minors (PRD §3, §5, §28). Pure functions,
 * so the policy is testable without a database.
 */

/** Consent states that keep a minor from booking and attending classes. */
const BLOCKING: ReadonlySet<GuardianConsentStatus> = new Set(['PENDING', 'DECLINED']);

export function consentBlocks(status: GuardianConsentStatus): boolean {
  return BLOCKING.has(status);
}

/**
 * Status reason on a child without a login who closed with their only
 * guardian's account. Restoring the child profile reactivates exactly these.
 */
export const CLOSED_WITH_GUARDIAN = 'Closed with the guardian account';

/** Purpose label that separates guardian links from every other keyed hash. */
export const LINK_PURPOSE = 'guardian-consent-link';

/** `<request id>.<64 hex>`: the request ID plus a keyed signature over it and its expiry. */
export const LINK_TOKEN_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{64}$/;

/** What the signature covers. A new expiry (a resent link) makes older links invalid. */
export function linkPayload(requestId: string, expiresAt: Date): string {
  return `${requestId}:${expiresAt.getTime()}`;
}

export function buildLinkToken(requestId: string, signature: string): string {
  return `${requestId}.${signature}`;
}

/** Splits a token into its request ID and signature, or null when malformed. */
export function parseLinkToken(token: string): { requestId: string; signature: string } | null {
  if (!LINK_TOKEN_PATTERN.test(token)) {
    return null;
  }
  const [requestId, signature] = token.split('.') as [string, string];
  return { requestId, signature };
}

/** "a***@example.com": enough for the learner to recognise the address. */
export function maskEmail(email: string | null): string | null {
  if (!email) {
    return null;
  }
  const at = email.indexOf('@');
  if (at < 1) {
    return '***';
  }
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/** "+92******4567": country code and last four digits. */
export function maskPhone(phone: string | null): string | null {
  if (!phone) {
    return null;
  }
  if (phone.length <= 7) {
    return '***';
  }
  return `${phone.slice(0, 3)}${'*'.repeat(phone.length - 7)}${phone.slice(-4)}`;
}

/** Minutes a learner waits before sending the guardian another link. */
export const RESEND_COOLDOWN_MINUTES = 10;
/** Links sent for one request before the learner must ask support. */
export const MAX_SENDS_PER_REQUEST = 8;

export type ResendBlock =
  { readonly code: 'too-soon'; readonly retryAt: Date } | { readonly code: 'limit' } | null;

export function resendBlock(
  request: { sentCount: number; lastSentAt: Date | null },
  now: Date,
): ResendBlock {
  if (request.sentCount >= MAX_SENDS_PER_REQUEST) {
    return { code: 'limit' };
  }
  if (request.lastSentAt) {
    const retryAt = new Date(request.lastSentAt.getTime() + RESEND_COOLDOWN_MINUTES * 60_000);
    if (retryAt > now) {
      return { code: 'too-soon', retryAt };
    }
  }
  return null;
}

export interface LearnerFacts {
  readonly userId: string;
  /** True when the learner signs in themself (not a child managed by a parent). */
  readonly hasLogin: boolean;
  readonly userStatus: UserStatus;
  readonly archived: boolean;
  readonly consent: GuardianConsentStatus;
  /** Null when the date of birth is unknown; treated as an adult (legacy rows). */
  readonly age: number | null;
}

export type LearnerBlock =
  | 'learner-inactive'
  | 'learner-archived'
  | 'guardian-consent-required'
  | 'guardian-must-book'
  | null;

/**
 * Why `actorUserId` may not book for this learner, or null. Minors need a
 * confirmed guardian, and a minor never books or pays alone: the guardian
 * books for them (PRD §3 "Child profiles cannot purchase ... independently").
 */
export function bookingBlock(
  learner: LearnerFacts,
  actorUserId: string,
  adultAge: number,
): LearnerBlock {
  const block = attendanceBlock(learner, adultAge);
  if (block) {
    return block;
  }
  const minor = learner.age !== null && learner.age < adultAge;
  if (minor && learner.hasLogin && learner.userId === actorUserId) {
    return 'guardian-must-book';
  }
  return null;
}

/** Why this learner may not join classes, or null. */
export function attendanceBlock(learner: LearnerFacts, adultAge: number): LearnerBlock {
  if (learner.userStatus !== 'ACTIVE') {
    return 'learner-inactive';
  }
  if (learner.archived) {
    return 'learner-archived';
  }
  const minor = learner.age !== null && learner.age < adultAge;
  if (minor && consentBlocks(learner.consent)) {
    return 'guardian-consent-required';
  }
  return null;
}
