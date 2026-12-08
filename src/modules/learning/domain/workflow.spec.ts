import { describe, expect, it } from 'vitest';
import { InvalidInputError, InvalidStateError } from '../../../common/errors/domain-error.js';
import { canUstadCorrect, missingForSubmission } from './assessment-policy.js';
import { assertApprovable, planCertificateTransition } from './certificate-policy.js';
import { assertEditable, planCurriculumTransition } from './curriculum-status.js';

describe('curriculum workflow (PRD §13)', () => {
  it('publishes only through review', () => {
    expect(planCurriculumTransition('DRAFT', 'submit')).toBe('IN_REVIEW');
    expect(planCurriculumTransition('IN_REVIEW', 'approve')).toBe('PUBLISHED');
    expect(() => planCurriculumTransition('DRAFT', 'approve')).toThrow(InvalidStateError);
    expect(planCurriculumTransition('IN_REVIEW', 'requestChanges')).toBe('DRAFT');
    expect(planCurriculumTransition('PUBLISHED', 'archive')).toBe('ARCHIVED');
    expect(planCurriculumTransition('ARCHIVED', 'restore')).toBe('DRAFT');
  });

  it('edits drafts only', () => {
    expect(() => assertEditable('DRAFT')).not.toThrow();
    expect(() => assertEditable('PUBLISHED')).toThrow(InvalidStateError);
  });
});

describe('assessment submission (PRD §14)', () => {
  it('requires a result and lesson type', () => {
    expect(
      missingForSubmission({ result: null, lessonType: null, hasCompletedRange: false }),
    ).toEqual(['result', 'lessonType']);
  });

  it('requires the completed range for a passed Hifz lesson', () => {
    expect(
      missingForSubmission({ result: 'PASSED', lessonType: 'SABAQ', hasCompletedRange: false }),
    ).toEqual(['completedRange']);
    expect(
      missingForSubmission({
        result: 'PASSED',
        lessonType: 'QAIDA_LESSON',
        hasCompletedRange: false,
        hasQaidaLesson: true,
      }),
    ).toEqual([]);
    expect(
      missingForSubmission({
        result: 'REPEAT_PARTIAL',
        lessonType: 'SABAQ',
        hasCompletedRange: false,
      }),
    ).toEqual([]);
  });
});

describe('lesson-type-aware submission (PRD §14)', () => {
  it('needs the Qaida lesson, not an ayah range, for a passed Qaida lesson', () => {
    expect(
      missingForSubmission({
        result: 'PASSED',
        lessonType: 'QAIDA_LESSON',
        hasCompletedRange: false,
      }),
    ).toEqual(['qaidaLesson']);
    expect(
      missingForSubmission({
        result: 'REPEAT_COMPLETE',
        lessonType: 'QAIDA_LESSON',
        hasCompletedRange: false,
      }),
    ).toEqual([]);
  });

  it('does not need a range for Nazra, Tajweed or general revision', () => {
    for (const lessonType of ['NAZRA', 'TAJWEED', 'REVISION'] as const) {
      expect(
        missingForSubmission({ result: 'PASSED', lessonType, hasCompletedRange: false }),
      ).toEqual([]);
    }
  });
});

describe('assessment correction window (PRD §14)', () => {
  const submittedAt = new Date('2026-12-01T10:00:00Z');

  it('lets the Ustad correct within the window only', () => {
    expect(canUstadCorrect(submittedAt, 14, new Date('2026-12-15T10:00:00Z'))).toBe(true);
    expect(canUstadCorrect(submittedAt, 14, new Date('2026-12-15T10:00:01Z'))).toBe(false);
  });

  it('closes immediately with a zero-day window and never opens for a draft', () => {
    expect(canUstadCorrect(submittedAt, 0, new Date('2026-12-01T10:00:01Z'))).toBe(false);
    expect(canUstadCorrect(null, 14, new Date())).toBe(false);
  });
});

describe('certificates (PRD §15, AC-38)', () => {
  it('moves through approval, rejection and revocation', () => {
    expect(planCertificateTransition('PENDING_APPROVAL', 'approve')).toBe('ISSUED');
    expect(planCertificateTransition('ISSUED', 'revoke')).toBe('REVOKED');
    expect(() => planCertificateTransition('REJECTED', 'approve')).toThrow(InvalidStateError);
  });

  it('needs a second person and, for Hifz, a passed exam and an academic assessment', () => {
    expect(() =>
      assertApprovable({
        kind: 'NAZRA_COMPLETION',
        requestedById: 'a',
        approverId: 'a',
        academicAssessment: undefined,
      }),
    ).toThrow(InvalidStateError);
    expect(() =>
      assertApprovable({
        kind: 'HIFZ_COMPLETE',
        requestedById: 'a',
        approverId: 'b',
        academicAssessment: undefined,
      }),
    ).toThrow(InvalidInputError);
    expect(() =>
      assertApprovable({
        kind: 'HIFZ_JUZ',
        requestedById: 'a',
        approverId: 'b',
        academicAssessment: 'Juz 30 tested',
      }),
    ).toThrow(InvalidInputError);
    expect(() =>
      assertApprovable({
        kind: 'HIFZ_JUZ',
        requestedById: 'a',
        approverId: 'b',
        academicAssessment: 'Juz 30 tested',
        hasPassedExam: true,
      }),
    ).not.toThrow();
  });
});
