import { describe, expect, it } from 'vitest';
import {
  complaintPenalty,
  MAX_PENALTY,
  type QualityCounts,
  qualityScore,
} from './quality-score.js';

const base: QualityCounts = {
  finalized: 20,
  ustadAbsent: 0,
  joined: 20,
  lateJoins: 0,
  completed: 20,
  assessed: 20,
  reviews: 5,
  reviewAverage: 5,
  dimensionAverage: 5,
  evaluations: 2,
  evaluationAverage: 5,
  renewalsDue: 4,
  renewed: 4,
  verifiedComplaints: 0,
  verifiedSafeguarding: 0,
};

describe('qualityScore', () => {
  it('scores a flawless record 100', () => {
    expect(qualityScore(base).score).toBe(100);
  });

  it('leaves out inputs without data and renormalises the weights', () => {
    const result = qualityScore({
      ...base,
      reviews: 1,
      evaluations: 0,
      evaluationAverage: null,
      renewalsDue: 0,
      renewed: 0,
      ustadAbsent: 10,
    });
    expect(result.inputs.reviews).toBeNull();
    expect(result.inputs.evaluations).toBeNull();
    expect(result.inputs.retention).toBeNull();
    // attendance 50 (w25), punctuality 100 (w15), assessments 100 (w15) → 77.27
    expect(result.score).toBe(77);
  });

  it('gives no score below the minimum sample', () => {
    expect(qualityScore({ ...base, finalized: 4 }).score).toBeNull();
  });

  it('subtracts verified complaints, capped, and never goes below 0', () => {
    expect(qualityScore({ ...base, verifiedComplaints: 2 }).score).toBe(80);
    expect(complaintPenalty({ ...base, verifiedComplaints: 3, verifiedSafeguarding: 2 })).toBe(
      MAX_PENALTY,
    );
    expect(
      qualityScore({ ...base, ustadAbsent: 20, assessed: 0, verifiedSafeguarding: 3 }).score,
    ).toBeGreaterThanOrEqual(0);
  });

  it('maps star means onto 0–100', () => {
    const result = qualityScore({ ...base, reviewAverage: 3, dimensionAverage: 3 });
    expect(result.inputs.reviews).toBe(50);
  });
});
