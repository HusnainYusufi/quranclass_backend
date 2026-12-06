import { isExclusionViolation } from '../../../infrastructure/prisma/prisma-errors.js';

/**
 * True when an insert or update of a class session hit one of the
 * no-double-booking exclusion constraints (AC-10).
 *
 * With the pg driver adapter, Prisma throws PrismaClientKnownRequestError
 * (code P2039) and keeps PostgreSQL's code in
 * `meta.driverAdapterError.cause.code` ("23P01"); the message also names the
 * constraint. Checked against a real violation on PostgreSQL 18.
 */
export function isSlotConflict(error: unknown): boolean {
  if (isExclusionViolation(error)) {
    return true;
  }
  const cause = driverCause(error);
  return cause?.['code'] === '23P01' || cause?.['originalCode'] === '23P01';
}

/** Which party already has a session at that time, when known. */
export function conflictingParty(error: unknown): 'ustad' | 'student' | null {
  const causeMessage = driverCause(error)?.['message'];
  const text = [
    error instanceof Error ? error.message : '',
    typeof causeMessage === 'string' ? causeMessage : '',
  ].join(' ');
  if (text.includes('class_sessions_teacher_no_overlap')) {
    return 'ustad';
  }
  if (text.includes('class_sessions_student_no_overlap')) {
    return 'student';
  }
  return null;
}

function driverCause(error: unknown): Record<string, unknown> | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const meta = (error as { meta?: unknown }).meta;
  const driver =
    meta && typeof meta === 'object'
      ? (meta as { driverAdapterError?: unknown }).driverAdapterError
      : undefined;
  const cause =
    driver && typeof driver === 'object' ? (driver as { cause?: unknown }).cause : undefined;
  return cause && typeof cause === 'object' ? (cause as Record<string, unknown>) : null;
}
