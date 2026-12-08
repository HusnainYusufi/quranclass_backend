import { describe, expect, it } from 'vitest';
import { countAyahs, mergeRanges } from './ayah-ranges.js';
import { progressKindFor, summarizeProgress } from './progress.js';

describe('mergeRanges', () => {
  it('merges overlapping and adjacent ranges per surah', () => {
    expect(
      mergeRanges([
        { surah: 2, fromAyah: 10, toAyah: 20 },
        { surah: 2, fromAyah: 1, toAyah: 5 },
        { surah: 2, fromAyah: 15, toAyah: 30 },
        { surah: 2, fromAyah: 6, toAyah: 9 },
        { surah: 1, fromAyah: 1, toAyah: 7 },
        { surah: 2, fromAyah: 40, toAyah: 45 },
      ]),
    ).toEqual([
      { surah: 1, fromAyah: 1, toAyah: 7 },
      { surah: 2, fromAyah: 1, toAyah: 30 },
      { surah: 2, fromAyah: 40, toAyah: 45 },
    ]);
  });

  it('never merges across surahs', () => {
    const merged = mergeRanges([
      { surah: 113, fromAyah: 1, toAyah: 5 },
      { surah: 114, fromAyah: 1, toAyah: 6 },
    ]);
    expect(merged).toHaveLength(2);
    expect(countAyahs(merged)).toBe(11);
  });
});

describe('summarizeProgress (AC-23)', () => {
  it('counts an ayah once and keeps memorization apart from revision', () => {
    const summary = summarizeProgress([
      { kind: 'MEMORIZATION', surah: 78, fromAyah: 1, toAyah: 20 },
      { kind: 'MEMORIZATION', surah: 78, fromAyah: 15, toAyah: 40 },
      { kind: 'REVISION', surah: 78, fromAyah: 1, toAyah: 10 },
    ]);
    expect(summary.memorization.ayahs).toBe(40);
    expect(summary.memorization.surahsComplete).toBe(1);
    expect(summary.revision.ayahs).toBe(10);
    expect(summary.revision.surahsComplete).toBe(0);
    expect(summary.surahs).toEqual([
      expect.objectContaining({ surah: 78, memorized: 40, revised: 10, read: 0 }),
    ]);
  });

  it('counts a complete juz', () => {
    // Juz 30 runs from 78:1 to the end: 37 surahs, 564 ayahs.
    const juz30 = summarizeProgress(
      [
        40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11,
        8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
      ].map((ayahs, index) => ({
        kind: 'MEMORIZATION' as const,
        surah: 78 + index,
        fromAyah: 1,
        toAyah: ayahs,
      })),
    );
    expect(juz30.memorization.juzComplete).toBe(1);
    expect(juz30.memorization.surahsComplete).toBe(37);
    expect(juz30.memorization.ayahs).toBe(564);
  });

  it('reports juz equivalents', () => {
    const summary = summarizeProgress([
      { kind: 'MEMORIZATION', surah: 2, fromAyah: 1, toAyah: 286 },
    ]);
    expect(summary.memorization.juzEquivalent).toBe(1.4);
    expect(summary.memorization.juzComplete).toBe(1);
  });

  it('maps lesson types to progress kinds', () => {
    expect(progressKindFor('SABAQ')).toBe('MEMORIZATION');
    expect(progressKindFor('MANZIL')).toBe('REVISION');
    expect(progressKindFor('QAIDA_LESSON')).toBeNull();
    expect(progressKindFor('TAJWEED')).toBe('NAZRA');
  });
});
