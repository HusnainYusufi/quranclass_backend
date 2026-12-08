import type { AgreementPolicy } from './agreement-terms.js';

const LEGACY_NO_SHOW_PAYS = 'Counts as a taught class.';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function wholeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/**
 * The policy a booking's agreement snapshot fixed (PRD §20: terms apply as
 * accepted). Reads the structured `policy` block, or the fields older
 * snapshots carried. Missing values stay undefined; callers fall back to
 * the current settings only for those.
 */
export function policyFromTerms(terms: unknown): Partial<AgreementPolicy> {
  const root = record(terms);
  if (!root) {
    return {};
  }
  const policy = record(root.policy);
  const cancellation = record(root.cancellation);
  const missed = record(root.missedClasses);
  const noticeHours =
    wholeNumber(policy?.cancellationNoticeHours) ?? wholeNumber(cancellation?.noticeHours);
  const result: { -readonly [K in keyof AgreementPolicy]?: AgreementPolicy[K] } = {};
  if (noticeHours !== undefined) {
    result.cancellationNoticeHours = noticeHours;
  }
  const rescheduleHours = wholeNumber(policy?.rescheduleNoticeHours) ?? noticeHours;
  if (rescheduleHours !== undefined) {
    result.rescheduleNoticeHours = rescheduleHours;
  }
  const grace = wholeNumber(policy?.graceMinutes) ?? wholeNumber(missed?.graceMinutes);
  if (grace !== undefined) {
    result.graceMinutes = grace;
  }
  const fee =
    wholeNumber(policy?.cancellationFeeBasisPoints) ?? wholeNumber(cancellation?.feeBasisPoints);
  if (fee !== undefined) {
    result.cancellationFeeBasisPoints = fee;
  }
  if (typeof policy?.studentNoShowPaysTeacher === 'boolean') {
    result.studentNoShowPaysTeacher = policy.studentNoShowPaysTeacher;
  } else if (typeof missed?.studentNoShow === 'string') {
    result.studentNoShowPaysTeacher = missed.studentNoShow === LEGACY_NO_SHOW_PAYS;
  }
  return result;
}

/** Snapshot values first; current settings fill only what the snapshot lacks. */
export function resolvePolicy(
  snapshot: Partial<AgreementPolicy>,
  defaults: AgreementPolicy,
): AgreementPolicy {
  const fee = snapshot.cancellationFeeBasisPoints ?? defaults.cancellationFeeBasisPoints;
  return {
    cancellationNoticeHours: snapshot.cancellationNoticeHours ?? defaults.cancellationNoticeHours,
    ...(fee === undefined ? {} : { cancellationFeeBasisPoints: fee }),
    rescheduleNoticeHours: snapshot.rescheduleNoticeHours ?? defaults.rescheduleNoticeHours,
    graceMinutes: snapshot.graceMinutes ?? defaults.graceMinutes,
    studentNoShowPaysTeacher:
      snapshot.studentNoShowPaysTeacher ?? defaults.studentNoShowPaysTeacher,
  };
}
