import { describe, expect, it } from 'vitest';
import { firstName, ratingDelta } from './rating.js';

describe('ratingDelta', () => {
  it('adds a new published review', () => {
    expect(ratingDelta(null, { rating: 4, status: 'PUBLISHED' })).toEqual({
      sumDelta: 4,
      countDelta: 1,
    });
  });

  it('adjusts the sum when the author edits the rating', () => {
    expect(
      ratingDelta({ rating: 2, status: 'PUBLISHED' }, { rating: 5, status: 'PUBLISHED' }),
    ).toEqual({ sumDelta: 3, countDelta: 0 });
  });

  it('removes a hidden review and restores it', () => {
    expect(
      ratingDelta({ rating: 3, status: 'PUBLISHED' }, { rating: 3, status: 'HIDDEN' }),
    ).toEqual({ sumDelta: -3, countDelta: -1 });
    expect(
      ratingDelta({ rating: 3, status: 'HIDDEN' }, { rating: 3, status: 'PUBLISHED' }),
    ).toEqual({ sumDelta: 3, countDelta: 1 });
  });

  it('ignores edits to a hidden review', () => {
    expect(ratingDelta({ rating: 1, status: 'HIDDEN' }, { rating: 5, status: 'HIDDEN' })).toEqual({
      sumDelta: 0,
      countDelta: 0,
    });
  });
});

describe('firstName', () => {
  it('keeps only the first name', () => {
    expect(firstName('  Ayesha Khan ')).toBe('Ayesha');
  });
});

describe('dimensionAverages', () => {
  it('averages each dimension to one decimal and leaves unrated ones null', async () => {
    const { dimensionAverages } = await import('./rating.js');
    expect(dimensionAverages({ a: { sum: 9, count: 2 }, b: { sum: 0, count: 0 } })).toEqual({
      a: 4.5,
      b: null,
    });
  });
});
