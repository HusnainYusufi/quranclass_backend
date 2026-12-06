/** The status other modules see for an assessment (event assessment.status_changed). */
export type PublishedAssessmentStatus = 'DRAFT' | 'SUBMITTED' | 'REVIEWED';

/** A submitted assessment with supervisor notes counts as reviewed. */
export function publishedStatus(assessment: {
  status: 'DRAFT' | 'SUBMITTED';
  supervisorNotes: string | null;
}): PublishedAssessmentStatus {
  if (assessment.status === 'DRAFT') {
    return 'DRAFT';
  }
  return assessment.supervisorNotes ? 'REVIEWED' : 'SUBMITTED';
}
