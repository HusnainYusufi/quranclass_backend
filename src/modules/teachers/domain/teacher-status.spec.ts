import { describe, expect, it } from 'vitest';
import { InvalidStateError } from '../../../common/errors/domain-error.js';
import { planTeacherTransition } from './teacher-status.js';

describe('planTeacherTransition', () => {
  it('reinstates to ACTIVE only when the agreement was accepted', () => {
    expect(planTeacherTransition('SUSPENDED', 'reinstate', true)).toBe('ACTIVE');
    expect(planTeacherTransition('SUSPENDED', 'reinstate', false)).toBe('PENDING_AGREEMENT');
  });

  it('never revives a deactivated Ustad', () => {
    expect(() => planTeacherTransition('DEACTIVATED', 'reinstate', true)).toThrow(
      InvalidStateError,
    );
  });

  it('cannot suspend an applicant', () => {
    expect(() => planTeacherTransition('APPLICANT', 'suspend', false)).toThrow(InvalidStateError);
  });
});
