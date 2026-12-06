import { describe, expect, it } from 'vitest';
import { InvalidStateError } from '../../../common/errors/domain-error.js';
import { OPEN_STATUSES, planApplicationTransition } from './application-status.js';

describe('planApplicationTransition (PRD §6)', () => {
  it('walks the happy path', () => {
    expect(planApplicationTransition('DRAFT', 'submit')).toBe('SUBMITTED');
    expect(planApplicationTransition('SUBMITTED', 'startReview')).toBe('UNDER_REVIEW');
    expect(planApplicationTransition('UNDER_REVIEW', 'scheduleInterview')).toBe(
      'INTERVIEW_SCHEDULED',
    );
    expect(planApplicationTransition('INTERVIEW_SCHEDULED', 'completeInterview')).toBe(
      'INTERVIEW_COMPLETED',
    );
    expect(planApplicationTransition('INTERVIEW_COMPLETED', 'approve')).toBe('APPROVED');
  });

  it('lets an applicant resubmit after documents are requested', () => {
    expect(planApplicationTransition('UNDER_REVIEW', 'requestDocuments')).toBe(
      'DOCUMENTS_REQUIRED',
    );
    expect(planApplicationTransition('DOCUMENTS_REQUIRED', 'submit')).toBe('SUBMITTED');
  });

  it('allows a second interview after a reassess recommendation', () => {
    expect(planApplicationTransition('INTERVIEW_COMPLETED', 'scheduleInterview')).toBe(
      'INTERVIEW_SCHEDULED',
    );
  });

  it.each(['APPROVED', 'REJECTED', 'DRAFT'] as const)(
    'cannot reject a %s application',
    (status) => {
      expect(() => planApplicationTransition(status, 'reject')).toThrow(InvalidStateError);
    },
  );

  it('cannot approve before the interview is completed', () => {
    expect(() => planApplicationTransition('UNDER_REVIEW', 'approve')).toThrow(InvalidStateError);
  });

  it('treats only APPROVED and REJECTED as closed', () => {
    expect(OPEN_STATUSES).not.toContain('APPROVED');
    expect(OPEN_STATUSES).not.toContain('REJECTED');
    expect(OPEN_STATUSES).toHaveLength(6);
  });
});
