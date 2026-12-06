import { describe, expect, it } from 'vitest';
import { SETTINGS } from '../../settings/domain/setting-definitions.js';
import { type CriterionScores, scoreInterview } from './interview-scoring.js';

const scoring = SETTINGS['teachers.interviewScoring'].defaultValue;
const all = (score: number): CriterionScores => ({
  recitation: score,
  tajweed: score,
  teaching: score,
  communication: score,
  experience: score,
  professionalism: score,
  technical: score,
});

describe('scoreInterview (PRD §6)', () => {
  it('applies the PRD weights exactly, in integers', () => {
    const result = scoreInterview(
      {
        recitation: 90,
        tajweed: 85,
        teaching: 80,
        communication: 75,
        experience: 70,
        professionalism: 90,
        technical: 60,
      },
      scoring,
    );
    expect(result.scoreHundredths).toBe(8175);
    expect(result.rank).toBe('ADVANCED');
  });

  it.each([
    [59, 'NOT_QUALIFIED'],
    [60, 'CERTIFIED'],
    [74, 'CERTIFIED'],
    [75, 'ADVANCED'],
    [89, 'ADVANCED'],
    [90, 'EXPERT'],
    [100, 'EXPERT'],
  ] as const)('a uniform score of %i ranks %s', (score, rank) => {
    expect(scoreInterview(all(score), scoring).rank).toBe(rank);
  });

  it('ranks at the boundary using hundredths, not rounding', () => {
    // 59.75: just below the Certified threshold.
    const result = scoreInterview({ ...all(60), technical: 55 }, scoring);
    expect(result.scoreHundredths).toBe(5975);
    expect(result.rank).toBe('NOT_QUALIFIED');
  });

  it('follows configured thresholds', () => {
    const strict = { ...scoring, thresholds: { certified: 70, advanced: 80, expert: 95 } };
    expect(scoreInterview(all(65), strict).rank).toBe('NOT_QUALIFIED');
  });
});
