import { describe, expect, it } from 'vitest';
import { JUZ_SPANS, globalIndex, juzOf, rangeProblem } from './quran.js';
import { JUZ_STARTS, SURAHS, TOTAL_AYAHS } from './quran-data.js';

describe('Quran reference data (Hafs)', () => {
  it('has 114 surahs numbered in order', () => {
    expect(SURAHS).toHaveLength(114);
    SURAHS.forEach((surah, index) => expect(surah.number).toBe(index + 1));
  });

  it('totals 6,236 ayahs', () => {
    expect(SURAHS.reduce((sum, surah) => sum + surah.ayahCount, 0)).toBe(6236);
    expect(TOTAL_AYAHS).toBe(6236);
  });

  it.each([
    [1, 7],
    [2, 286],
    [3, 200],
    [4, 176],
    [36, 83],
    [67, 30],
    [114, 6],
  ])('surah %i has %i ayahs', (number, ayahs) => {
    expect(SURAHS[number - 1]?.ayahCount).toBe(ayahs);
  });

  it('has 30 juz starting in order, from 1:1 to 78:1', () => {
    expect(JUZ_STARTS).toHaveLength(30);
    expect(JUZ_STARTS[0]).toMatchObject({ startSurah: 1, startAyah: 1 });
    expect(JUZ_STARTS[29]).toMatchObject({ startSurah: 78, startAyah: 1 });
    const positions = JUZ_STARTS.map((juz) => globalIndex(juz.startSurah, juz.startAyah));
    positions.slice(1).forEach((position, index) => {
      expect(position).toBeGreaterThan(positions[index] ?? 0);
    });
    for (const juz of JUZ_STARTS) {
      expect(juz.startAyah).toBeLessThanOrEqual(SURAHS[juz.startSurah - 1]?.ayahCount ?? 0);
    }
  });

  it('covers every ayah exactly once with juz spans', () => {
    expect(JUZ_SPANS[0]?.first).toBe(1);
    expect(JUZ_SPANS[29]?.last).toBe(6236);
    expect(JUZ_SPANS.reduce((sum, span) => sum + span.last - span.first + 1, 0)).toBe(6236);
  });

  it('finds the juz of an ayah', () => {
    expect(juzOf(2, 141)).toBe(1);
    expect(juzOf(2, 142)).toBe(2);
    expect(juzOf(114, 6)).toBe(30);
    expect(juzOf(18, 74)).toBe(15);
    expect(juzOf(18, 75)).toBe(16);
  });

  it('validates ayah ranges against surah lengths', () => {
    expect(rangeProblem({ surah: 1, fromAyah: 1, toAyah: 7 })).toBeNull();
    expect(rangeProblem({ surah: 1, fromAyah: 1, toAyah: 8 })).toMatch(/1 to 7/);
    expect(rangeProblem({ surah: 115, fromAyah: 1, toAyah: 1 })).toMatch(/114/);
    expect(rangeProblem({ surah: 2, fromAyah: 10, toAyah: 9 })).toMatch(/must not come after/);
  });
});
