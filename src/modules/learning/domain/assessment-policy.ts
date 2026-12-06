import type {
  AssessmentResult,
  LessonType,
  SessionStatus,
} from '../../../generated/prisma/enums.js';
import { needsRange } from './progress.js';

/** Sessions an Ustad may start a draft assessment for. */
export const DRAFTABLE_SESSION_STATUSES: ReadonlySet<SessionStatus> = new Set([
  'SCHEDULED',
  'WAITING_FOR_USTAD',
  'WAITING_FOR_STUDENT',
  'IN_PROGRESS',
  'COMPLETED',
  'INTERRUPTED',
  'UNDER_REVIEW',
]);

/** Sessions whose assessment may be submitted: the class took place. */
export const SUBMITTABLE_SESSION_STATUSES: ReadonlySet<SessionStatus> = new Set([
  'COMPLETED',
  'INTERRUPTED',
]);

export interface SubmissionFacts {
  readonly result: AssessmentResult | null;
  readonly lessonType: LessonType | null;
  readonly hasCompletedRange: boolean;
}

/** What is missing before an assessment can be submitted. */
export function missingForSubmission(facts: SubmissionFacts): string[] {
  const missing: string[] = [];
  if (!facts.result) {
    missing.push('result');
  }
  if (!facts.lessonType) {
    missing.push('lessonType');
  }
  if (
    facts.result === 'PASSED' &&
    facts.lessonType &&
    needsRange(facts.lessonType) &&
    !facts.hasCompletedRange
  ) {
    missing.push('completedRange');
  }
  return missing;
}
