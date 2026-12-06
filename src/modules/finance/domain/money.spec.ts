import { describe, expect, it } from 'vitest';
import { applyBasisPoints } from './money.js';

describe('applyBasisPoints', () => {
  it('rounds half up in integers', () => {
    expect(applyBasisPoints(10_000, 2000)).toBe(2000);
    expect(applyBasisPoints(333, 2000)).toBe(67); // 66.6
    expect(applyBasisPoints(5, 1000)).toBe(1); // 0.5 rounds up
    expect(applyBasisPoints(4, 1000)).toBe(0); // 0.4
  });

  it('rejects floats, negatives and out-of-range rates', () => {
    expect(() => applyBasisPoints(10.5, 100)).toThrow(RangeError);
    expect(() => applyBasisPoints(-1, 100)).toThrow(RangeError);
    expect(() => applyBasisPoints(100, 10_001)).toThrow(RangeError);
  });
});
