import { describe, expect, it } from 'vitest';
import { toPosition } from './live-class.use-cases.js';

describe('toPosition', () => {
  it('reads a stored reading position', () => {
    expect(
      toPosition({
        surahNumber: 2,
        ayah: 255,
        page: 42,
        juz: 3,
        updatedAt: '2026-12-07T10:00:00.000Z',
        seq: 1765101600000,
      }),
    ).toEqual({
      surahNumber: 2,
      ayah: 255,
      page: 42,
      juz: 3,
      updatedAt: '2026-12-07T10:00:00.000Z',
      seq: 1765101600000,
    });
  });

  it('keeps missing or malformed parts empty instead of guessing', () => {
    expect(
      toPosition({ page: 12.5, ayah: '3', updatedAt: '2026-12-07T10:00:00.000Z', seq: 1 }),
    ).toEqual({
      surahNumber: null,
      ayah: null,
      page: null,
      juz: null,
      updatedAt: '2026-12-07T10:00:00.000Z',
      seq: 1,
    });
  });

  it('ignores values without an order or a time', () => {
    expect(toPosition(null)).toBeNull();
    expect(toPosition('page 3')).toBeNull();
    expect(toPosition({ page: 3 })).toBeNull();
    expect(toPosition({ page: 3, seq: 1 })).toBeNull();
  });
});
