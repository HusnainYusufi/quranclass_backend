/** What a review contributes to an Ustad's rating totals. */
export interface RatingState {
  readonly rating: number;
  readonly status: 'PUBLISHED' | 'HIDDEN';
}

/**
 * How the Ustad's rating sum and count change when a review goes from
 * `before` to `after` (null = absent). Only published reviews count.
 */
export function ratingDelta(
  before: RatingState | null,
  after: RatingState | null,
): { sumDelta: number; countDelta: number } {
  const contribution = (state: RatingState | null) =>
    state?.status === 'PUBLISHED' ? { sum: state.rating, count: 1 } : { sum: 0, count: 0 };
  const from = contribution(before);
  const to = contribution(after);
  return { sumDelta: to.sum - from.sum, countDelta: to.count - from.count };
}

/** Public reviews show the author's first name only (PRD §28 data minimisation). */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? '';
}

/** Average to one decimal, or null with nothing to average. */
export function average(sum: number, count: number): number | null {
  return count > 0 ? Math.round((sum * 10) / count) / 10 : null;
}

export interface DimensionRow {
  readonly sum: number;
  readonly count: number;
}

/** Per-dimension averages; a dimension nobody rated stays null. */
export function dimensionAverages<K extends string>(
  rows: Readonly<Record<K, DimensionRow>>,
): Record<K, number | null> {
  return Object.fromEntries(
    Object.entries<DimensionRow>(rows).map(([key, row]) => [key, average(row.sum, row.count)]),
  ) as Record<K, number | null>;
}
