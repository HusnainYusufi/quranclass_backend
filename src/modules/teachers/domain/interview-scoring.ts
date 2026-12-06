import { TeacherRank } from '../../../generated/prisma/enums.js';
import type { InterviewScoring } from '../../settings/index.js';

export interface CriterionScores {
  readonly recitation: number;
  readonly tajweed: number;
  readonly teaching: number;
  readonly communication: number;
  readonly experience: number;
  readonly professionalism: number;
  readonly technical: number;
}

export interface InterviewResult {
  /** Weighted score × 100, exact in integers: Σ score × weight, weights summing to 100. */
  readonly scoreHundredths: number;
  readonly rank: TeacherRank;
}

/** PRD §6: weighted score from 0–100 criterion scores, then rank by thresholds. */
export function scoreInterview(
  scores: CriterionScores,
  scoring: InterviewScoring,
): InterviewResult {
  const { weights, thresholds } = scoring;
  const scoreHundredths =
    scores.recitation * weights.recitation +
    scores.tajweed * weights.tajweed +
    scores.teaching * weights.teaching +
    scores.communication * weights.communication +
    scores.experience * weights.experience +
    scores.professionalism * weights.professionalism +
    scores.technical * weights.technical;

  const rank =
    scoreHundredths >= thresholds.expert * 100
      ? TeacherRank.EXPERT
      : scoreHundredths >= thresholds.advanced * 100
        ? TeacherRank.ADVANCED
        : scoreHundredths >= thresholds.certified * 100
          ? TeacherRank.CERTIFIED
          : TeacherRank.NOT_QUALIFIED;

  return { scoreHundredths, rank };
}
