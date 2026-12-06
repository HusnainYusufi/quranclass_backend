import { JUZ_STARTS, SURAHS, type SurahData, TOTAL_AYAHS } from './quran-data.js';

export interface AyahRange {
  readonly surah: number;
  readonly fromAyah: number;
  readonly toAyah: number;
}

/** Ayahs before each surah: surah n starts at global position OFFSETS[n - 1] + 1. */
const OFFSETS: readonly number[] = SURAHS.reduce<number[]>(
  (offsets, surah, index) => [...offsets, (offsets[index] ?? 0) + surah.ayahCount],
  [0],
);

export function surah(number: number): SurahData | null {
  return SURAHS[number - 1] ?? null;
}

/** 1-based position of an ayah in the whole Quran (1 … 6236). */
export function globalIndex(surahNumber: number, ayah: number): number {
  return (OFFSETS[surahNumber - 1] ?? 0) + ayah;
}

/** Why a reference is invalid, or null when it is valid. */
export function rangeProblem(range: AyahRange): string | null {
  const meta = surah(range.surah);
  if (!meta) {
    return 'Surah must be between 1 and 114.';
  }
  if (range.fromAyah < 1 || range.toAyah > meta.ayahCount) {
    return `${meta.transliteration} has ayahs 1 to ${meta.ayahCount}.`;
  }
  if (range.fromAyah > range.toAyah) {
    return 'The first ayah must not come after the last.';
  }
  return null;
}

export interface JuzSpan {
  readonly number: number;
  /** Global positions, inclusive. */
  readonly first: number;
  readonly last: number;
}

/** Each juz as a span of global ayah positions. */
export const JUZ_SPANS: readonly JuzSpan[] = JUZ_STARTS.map((juz, index) => {
  const next = JUZ_STARTS[index + 1];
  return {
    number: juz.number,
    first: globalIndex(juz.startSurah, juz.startAyah),
    last: next ? globalIndex(next.startSurah, next.startAyah) - 1 : TOTAL_AYAHS,
  };
});

/** The juz an ayah belongs to. */
export function juzOf(surahNumber: number, ayah: number): number {
  const position = globalIndex(surahNumber, ayah);
  return JUZ_SPANS.find((span) => position >= span.first && position <= span.last)?.number ?? 30;
}
