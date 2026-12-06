import type { LessonType, ProgressKind } from '../../../generated/prisma/enums.js';
import { countAyahs, mergeRanges } from './ayah-ranges.js';
import { type AyahRange, globalIndex, JUZ_SPANS, surah } from './quran.js';
import { SURAHS, TOTAL_AYAHS } from './quran-data.js';

/** Which progress a passed lesson adds (ARCHITECTURE §5.10). */
export function progressKindFor(lessonType: LessonType): ProgressKind {
  switch (lessonType) {
    case 'SABAQ':
      return 'MEMORIZATION';
    case 'SABQI':
    case 'MANZIL':
    case 'REVISION':
      return 'REVISION';
    case 'NAZRA':
    case 'QAIDA_LESSON':
    case 'TAJWEED':
      return 'NAZRA';
  }
}

/** Lesson types whose passed result needs the completed ayah range. */
export function needsRange(lessonType: LessonType): boolean {
  return lessonType === 'SABAQ' || lessonType === 'SABQI' || lessonType === 'MANZIL';
}

export interface ProgressInput extends AyahRange {
  readonly kind: ProgressKind;
}

export interface SurahCoverage {
  readonly surah: number;
  readonly ayahCount: number;
  readonly memorized: number;
  readonly revised: number;
  readonly read: number;
  readonly memorizedRanges: readonly AyahRange[];
}

export interface KindTotals {
  readonly ayahs: number;
  readonly surahsComplete: number;
  /** Juz with every ayah covered. */
  readonly juzComplete: number;
  /** Ayahs as juz, one decimal: 6236 ayahs = 30. */
  readonly juzEquivalent: number;
  readonly percent: number;
}

export interface ProgressSummary {
  readonly memorization: KindTotals;
  readonly revision: KindTotals;
  readonly nazra: KindTotals;
  readonly surahs: readonly SurahCoverage[];
}

function totals(merged: readonly AyahRange[]): KindTotals {
  const ayahs = countAyahs(merged);
  const surahsComplete = merged.filter(
    (range) => range.fromAyah === 1 && range.toAyah === surah(range.surah)?.ayahCount,
  ).length;
  const spans = merged.map((range) => ({
    first: globalIndex(range.surah, range.fromAyah),
    last: globalIndex(range.surah, range.toAyah),
  }));
  // A juz is complete when walking its ayahs never leaves a covered span.
  const juzComplete = JUZ_SPANS.filter((juz) => {
    let position = juz.first;
    while (position <= juz.last) {
      const span = spans.find((s) => position >= s.first && position <= s.last);
      if (!span) {
        return false;
      }
      position = span.last + 1;
    }
    return true;
  }).length;
  return {
    ayahs,
    surahsComplete,
    juzComplete,
    juzEquivalent: Math.round((ayahs * 300) / TOTAL_AYAHS) / 10,
    percent: Math.round((ayahs * 1000) / TOTAL_AYAHS) / 10,
  };
}

/**
 * Progress from passed ranges. Memorization, revision and reading are kept
 * apart; overlapping ranges count once (AC-23). History is per learner, not
 * per Ustad, so it survives a change of Ustad.
 */
export function summarizeProgress(records: readonly ProgressInput[]): ProgressSummary {
  const byKind = (kind: ProgressKind) =>
    mergeRanges(records.filter((record) => record.kind === kind));
  const memorized = byKind('MEMORIZATION');
  const revised = byKind('REVISION');
  const read = byKind('NAZRA');
  const touched = new Set([...memorized, ...revised, ...read].map((range) => range.surah));
  const surahs = SURAHS.filter((meta) => touched.has(meta.number)).map((meta) => {
    const of = (ranges: readonly AyahRange[]) =>
      ranges.filter((range) => range.surah === meta.number);
    return {
      surah: meta.number,
      ayahCount: meta.ayahCount,
      memorized: countAyahs(of(memorized)),
      revised: countAyahs(of(revised)),
      read: countAyahs(of(read)),
      memorizedRanges: of(memorized),
    };
  });
  return {
    memorization: totals(memorized),
    revision: totals(revised),
    nazra: totals(read),
    surahs,
  };
}
