/**
 * Internal Ustad quality score (PRD §21): attendance, punctuality, assessment
 * completion, reviews, moderator evaluations and retention, less a penalty for
 * verified complaints. Plain functions so the weighting is unit tested.
 *
 * The score is for staff (coaching, rank reviews); it is never shown to
 * learners and does not drive marketplace order (PRD §31 "improve service,
 * not solely commercial ranking").
 */

/** Fewer finalized classes than this in the window: no score yet. */
export const MIN_SAMPLE = 5;
/** Fewer published reviews than this: the review input is left out. */
export const MIN_REVIEWS = 3;
export const PENALTY_PER_VERIFIED_COMPLAINT = 10;
export const PENALTY_PER_VERIFIED_SAFEGUARDING = 25;
export const MAX_PENALTY = 60;

export const QUALITY_WEIGHTS = {
  attendance: 25,
  punctuality: 15,
  assessments: 15,
  reviews: 20,
  evaluations: 10,
  retention: 15,
} as const;
export type QualityInput = keyof typeof QUALITY_WEIGHTS;

export interface QualityCounts {
  /** Classes with a final attendance result in the window. */
  readonly finalized: number;
  /** Of those, the Ustad was absent (USTAD_NO_SHOW or BOTH_ABSENT). */
  readonly ustadAbsent: number;
  /** Classes the Ustad joined, and of those joined more than five minutes late. */
  readonly joined: number;
  readonly lateJoins: number;
  /** Completed classes, and of those with a submitted or reviewed assessment. */
  readonly completed: number;
  readonly assessed: number;
  /** Published reviews in the window: count and mean overall rating (1–5). */
  readonly reviews: number;
  readonly reviewAverage: number | null;
  /** Mean of the five sub-ratings across those reviews, when any were rated. */
  readonly dimensionAverage: number | null;
  /** Moderator evaluations (1–5). */
  readonly evaluations: number;
  readonly evaluationAverage: number | null;
  /** Monthly periods that came up for renewal, and of those renewed. */
  readonly renewalsDue: number;
  readonly renewed: number;
  readonly verifiedComplaints: number;
  readonly verifiedSafeguarding: number;
}

export interface QualityScore {
  /** 0–100, or null with too little activity. */
  readonly score: number | null;
  readonly inputs: Record<QualityInput, number | null>;
  readonly penalty: number;
  readonly weights: typeof QUALITY_WEIGHTS;
}

const pct = (part: number, whole: number): number | null =>
  whole > 0 ? Math.round((part * 100) / whole) : null;

/** A 1–5 mean as 0–100. */
const fromStars = (stars: number | null): number | null =>
  stars === null ? null : Math.round(((Math.min(5, Math.max(1, stars)) - 1) / 4) * 100);

export function qualityInputs(counts: QualityCounts): Record<QualityInput, number | null> {
  const stars =
    counts.reviews >= MIN_REVIEWS && counts.reviewAverage !== null
      ? counts.dimensionAverage === null
        ? counts.reviewAverage
        : (counts.reviewAverage + counts.dimensionAverage) / 2
      : null;
  return {
    attendance: pct(counts.finalized - counts.ustadAbsent, counts.finalized),
    punctuality: pct(counts.joined - counts.lateJoins, counts.joined),
    assessments: pct(counts.assessed, counts.completed),
    reviews: fromStars(stars),
    evaluations: counts.evaluations > 0 ? fromStars(counts.evaluationAverage) : null,
    retention: pct(counts.renewed, counts.renewalsDue),
  };
}

export function complaintPenalty(counts: QualityCounts): number {
  return Math.min(
    MAX_PENALTY,
    counts.verifiedComplaints * PENALTY_PER_VERIFIED_COMPLAINT +
      counts.verifiedSafeguarding * PENALTY_PER_VERIFIED_SAFEGUARDING,
  );
}

/**
 * Weighted mean of the inputs that have data (weights renormalised over
 * them), minus the complaint penalty, clamped to 0–100.
 */
export function qualityScore(counts: QualityCounts): QualityScore {
  const inputs = qualityInputs(counts);
  const penalty = complaintPenalty(counts);
  if (counts.finalized < MIN_SAMPLE) {
    return { score: null, inputs, penalty, weights: QUALITY_WEIGHTS };
  }
  let weighted = 0;
  let weight = 0;
  for (const key of Object.keys(QUALITY_WEIGHTS) as QualityInput[]) {
    const value = inputs[key];
    if (value !== null) {
      weighted += value * QUALITY_WEIGHTS[key];
      weight += QUALITY_WEIGHTS[key];
    }
  }
  const base = weight > 0 ? weighted / weight : 0;
  const score = Math.max(0, Math.min(100, Math.round(base - penalty)));
  return { score, inputs, penalty, weights: QUALITY_WEIGHTS };
}
