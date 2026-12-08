import type { SessionStatus } from '../../../generated/prisma/enums.js';
import type { PresenceRole } from './session-status.js';

/**
 * Rules for the live classroom beyond attendance itself (PRD §10-§12): ending
 * a class, late-arrival notices, outcome disputes and chat safety. Plain
 * functions: no clock, no database.
 */

const MINUTE = 60_000;

// ── Ending a class ──────────────────────────────────────────────────────────

/** Why the Ustad ended the class before its scheduled end. */
export const EARLY_END_REASONS = [
  'LESSON_COMPLETE',
  'STUDENT_LEFT',
  'STUDENT_UNWELL',
  'TECHNICAL',
  'SAFEGUARDING',
  'OTHER',
] as const;
export type EarlyEndReason = (typeof EARLY_END_REASONS)[number];

/** True when ending now would end the class before its scheduled end. */
export function isEarlyEnd(session: { endsAt: Date }, now: Date): boolean {
  return now < session.endsAt;
}

// ── Late arrival ────────────────────────────────────────────────────────────

export interface LatePolicy {
  /** Minutes after the start before the missing party is told the other is waiting. */
  readonly nudgeMinutes: number;
  /** Minutes after the start from which a missing Ustad is reported to staff. */
  readonly lateThresholdMinutes: number;
  /** Minutes after the start when a missing party becomes a no-show. */
  readonly graceMinutes: number;
}

export interface LateState {
  readonly startsAt: Date;
  /** Who has joined at least once so far. */
  readonly joined: ReadonlySet<PresenceRole>;
  /** Who is connected now. */
  readonly connected: ReadonlySet<PresenceRole>;
  readonly nudgeSent: boolean;
  readonly alertSent: boolean;
}

export interface LateNotices {
  /** The party to nudge ("your Ustad is waiting"), or null. */
  readonly nudge: PresenceRole | null;
  /** Tell staff the Ustad has not arrived. */
  readonly staffAlert: boolean;
}

/**
 * Notices due now for a class still waiting to start. Each is sent once. They
 * stop at the no-show deadline, when attendance decides the class instead.
 */
export function lateNotices(state: LateState, policy: LatePolicy, now: Date): LateNotices {
  const start = state.startsAt.getTime();
  const elapsed = now.getTime() - start;
  if (elapsed < 0 || elapsed >= policy.graceMinutes * MINUTE) {
    return { nudge: null, staffAlert: false };
  }
  let nudge: PresenceRole | null = null;
  if (!state.nudgeSent && elapsed >= policy.nudgeMinutes * MINUTE) {
    if (state.connected.has('USTAD') && !state.joined.has('STUDENT')) {
      nudge = 'STUDENT';
    } else if (state.connected.has('STUDENT') && !state.joined.has('USTAD')) {
      nudge = 'USTAD';
    }
  }
  const staffAlert =
    !state.alertSent &&
    !state.joined.has('USTAD') &&
    elapsed >= policy.lateThresholdMinutes * MINUTE;
  return { nudge, staffAlert };
}

// ── Disputes ────────────────────────────────────────────────────────────────

/** Outcomes a participant may dispute; the others already go to staff. */
export const DISPUTABLE_STATUSES: readonly SessionStatus[] = [
  'COMPLETED',
  'STUDENT_NO_SHOW',
  'USTAD_NO_SHOW',
];

export const DISPUTE_REASONS = [
  'WRONG_NO_SHOW',
  'CLASS_DID_NOT_HAPPEN',
  'CLASS_TOO_SHORT',
  'TECHNICAL_PROBLEM',
  'OTHER',
] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export type DisputeBlock =
  | 'class-not-finished'
  | 'class-already-under-review'
  | 'class-not-disputable'
  | 'class-already-disputed'
  | 'dispute-window-closed'
  | null;

/** Why this outcome cannot be disputed now, or null when it can. */
export function disputeBlock(
  session: { status: SessionStatus; finalizedAt: Date | null; disputedAt: Date | null },
  windowHours: number,
  now: Date,
): DisputeBlock {
  if (session.disputedAt) {
    return 'class-already-disputed';
  }
  if (!session.finalizedAt) {
    return 'class-not-finished';
  }
  if (
    session.status === 'UNDER_REVIEW' ||
    session.status === 'BOTH_ABSENT' ||
    session.status === 'INTERRUPTED'
  ) {
    return 'class-already-under-review';
  }
  if (!DISPUTABLE_STATUSES.includes(session.status)) {
    return 'class-not-disputable';
  }
  if (now.getTime() > disputeDeadline(session.finalizedAt, windowHours).getTime()) {
    return 'dispute-window-closed';
  }
  return null;
}

export function disputeDeadline(finalizedAt: Date, windowHours: number): Date {
  return new Date(finalizedAt.getTime() + windowHours * 3_600_000);
}

// ── Chat ────────────────────────────────────────────────────────────────────

/** Web addresses, bare domains and contact handles that move a chat off the platform. */
const LINK_PATTERN =
  /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|pk|io|me|app|ly|link|co|info|xyz)\b(\/\S*)?|wa\.me|t\.me/i;

export function containsLink(text: string): boolean {
  return LINK_PATTERN.test(text);
}

/** Whole years between a date of birth and now. */
export function ageOn(dateOfBirth: Date, now: Date): number {
  let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < dateOfBirth.getUTCMonth() ||
    (now.getUTCMonth() === dateOfBirth.getUTCMonth() &&
      now.getUTCDate() < dateOfBirth.getUTCDate());
  if (beforeBirthday) {
    age -= 1;
  }
  return age;
}
