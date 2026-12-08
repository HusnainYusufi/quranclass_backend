import { describe, expect, it } from 'vitest';
import { type MushafDataset, validateMushafDataset } from './mushaf-dataset.js';
import { JUZ_SPANS } from './quran.js';
import { JUZ_STARTS, SURAHS, TOTAL_AYAHS } from './quran-data.js';

/**
 * A structurally complete dataset with placeholder strings, one page per
 * Surah. It holds no Quranic text: only the shape is under test.
 */
function syntheticDataset(): MushafDataset {
  const ayahs: MushafDataset['ayahs'] = [];
  let position = 0;
  for (const s of SURAHS) {
    for (let ayah = 1; ayah <= s.ayahCount; ayah += 1) {
      position += 1;
      const juz = JUZ_SPANS.find((span) => position >= span.first && position <= span.last)!.number;
      ayahs.push({
        surah: s.number,
        ayah,
        text: `placeholder ${s.number}:${ayah}`,
        page: s.number,
        juz,
      });
    }
  }
  return {
    edition: {
      key: 'test-edition',
      name: 'Test edition',
      script: 'UTHMANI',
      sourceName: 'Synthetic fixture',
      licence: 'Test only',
    },
    pages: SURAHS.map((s) => ({
      page: s.number,
      startSurah: s.number,
      startAyah: 1,
      endSurah: s.number,
      endAyah: s.ayahCount,
    })),
    ayahs,
  };
}

describe('validateMushafDataset (PRD §13)', () => {
  it('accepts a complete, consistent dataset', () => {
    const dataset = syntheticDataset();
    expect(dataset.ayahs).toHaveLength(TOTAL_AYAHS);
    expect(validateMushafDataset(dataset, SURAHS, JUZ_STARTS)).toEqual([]);
  });

  it('requires the licensed source and licence', () => {
    const dataset = syntheticDataset();
    dataset.edition.sourceName = ' ';
    dataset.edition.licence = '';
    const errors = validateMushafDataset(dataset, SURAHS, JUZ_STARTS);
    expect(errors.some((e) => e.includes('sourceName'))).toBe(true);
    expect(errors.some((e) => e.includes('licence'))).toBe(true);
  });

  it('rejects a bad key and script', () => {
    const dataset = syntheticDataset();
    dataset.edition.key = 'Bad Key';
    dataset.edition.script = 'LATIN';
    const errors = validateMushafDataset(dataset, SURAHS, JUZ_STARTS);
    expect(errors.some((e) => e.startsWith('edition.key'))).toBe(true);
    expect(errors.some((e) => e.startsWith('edition.script'))).toBe(true);
  });

  it('finds missing, duplicate and empty ayahs', () => {
    const dataset = syntheticDataset();
    dataset.ayahs[1] = { ...dataset.ayahs[0]! };
    dataset.ayahs[2] = { ...dataset.ayahs[2]!, text: '' };
    const errors = validateMushafDataset(dataset, SURAHS, JUZ_STARTS);
    expect(errors).toContain('duplicate ayah 1:1');
    expect(errors).toContain('ayah 1:3 has no text');
    expect(errors).toContain('some ayahs are missing');
  });

  it('rejects untrimmed text and control characters', () => {
    const dataset = syntheticDataset();
    dataset.ayahs[0] = { ...dataset.ayahs[0]!, text: ' padded' };
    dataset.ayahs[1] = { ...dataset.ayahs[1]!, text: `bad${String.fromCharCode(0)}text` };
    const errors = validateMushafDataset(dataset, SURAHS, JUZ_STARTS);
    expect(errors).toContain('ayah 1:1 has leading or trailing whitespace');
    expect(errors).toContain('ayah 1:2 contains a control character');
  });

  it('checks page continuity and the juz of each ayah', () => {
    const dataset = syntheticDataset();
    dataset.pages = dataset.pages.filter((p) => p.page !== 2);
    dataset.ayahs[0] = { ...dataset.ayahs[0]!, juz: 2 };
    const errors = validateMushafDataset(dataset, SURAHS, JUZ_STARTS);
    expect(errors.some((e) => e.startsWith('pages must be numbered'))).toBe(true);
    expect(errors).toContain('ayah 1:1 is in juz 1, not 2');
  });

  it('caps the error list at 50', () => {
    const dataset = syntheticDataset();
    dataset.ayahs = dataset.ayahs.map((a) => ({ ...a, text: '' }));
    expect(validateMushafDataset(dataset, SURAHS, JUZ_STARTS)).toHaveLength(50);
  });
});
