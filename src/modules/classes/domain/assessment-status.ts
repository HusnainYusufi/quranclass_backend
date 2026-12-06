/** Where the Ustad's assessment of a class stands, from the classes module's view. */
export type SessionAssessmentStatus = 'NONE' | 'DRAFT' | 'SUBMITTED' | 'REVIEWED';

const ORDER: readonly SessionAssessmentStatus[] = ['NONE', 'DRAFT', 'SUBMITTED', 'REVIEWED'];

/**
 * The statuses a session may move from to reach `next`. The read model only
 * moves forward, so a late or repeated event never undoes a newer one.
 */
export function statusesBefore(next: SessionAssessmentStatus): SessionAssessmentStatus[] {
  return ORDER.slice(0, ORDER.indexOf(next));
}
