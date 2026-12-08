import { InvalidInputError, InvalidStateError } from '../../../common/errors/domain-error.js';
import type {
  CertificateKind,
  HifzExamKind,
  HifzExamStatus,
} from '../../../generated/prisma/enums.js';
import { mergeRanges } from './ayah-ranges.js';
import { type AyahRange, globalIndex, JUZ_SPANS } from './quran.js';

export const ALL_JUZ: readonly number[] = Array.from({ length: 30 }, (_, index) => index + 1);

/** The Juz an exam covers: the given ones for a Juz exam, all 30 for complete Hifz. */
export function examJuz(kind: HifzExamKind, juz: readonly number[] | undefined): number[] {
  if (kind === 'COMPLETE') {
    return [...ALL_JUZ];
  }
  const unique = [...new Set(juz ?? [])].sort((a, b) => a - b);
  if (unique.length === 0 || unique.some((value) => value < 1 || value > 30)) {
    throw new InvalidInputError(
      'hifz-exam-juz-invalid',
      'Choose the Juz to examine, from 1 to 30.',
    );
  }
  return unique;
}

export interface JuzResult {
  readonly juz: number;
  /** 0 to 100. */
  readonly score: number;
  readonly mistakes: number;
  readonly passed: boolean;
  readonly note?: string | null | undefined;
}

/** Results must cover exactly the examined Juz; the exam passes when every Juz passes. */
export function decideExam(
  examined: readonly number[],
  results: readonly JuzResult[],
): 'PASSED' | 'FAILED' {
  const given = new Set(results.map((result) => result.juz));
  if (
    given.size !== results.length ||
    given.size !== examined.length ||
    examined.some((juz) => !given.has(juz))
  ) {
    throw new InvalidInputError(
      'hifz-exam-results-incomplete',
      'Give one result for each examined Juz.',
      { juz: [...examined] },
    );
  }
  return results.every((result) => result.passed) ? 'PASSED' : 'FAILED';
}

export function assertOpen(status: HifzExamStatus): void {
  if (status !== 'SCHEDULED') {
    throw new InvalidStateError(
      'hifz-exam-closed',
      'This exam has already been decided or cancelled.',
      {
        status,
      },
    );
  }
}

/** Percent (one decimal) of each Juz the learner has memorized, from passed Sabaq ranges. */
export function juzCoverage(
  memorized: readonly AyahRange[],
  juzList: readonly number[],
): { juz: number; percent: number }[] {
  const merged = mergeRanges(memorized);
  return juzList.map((juz) => {
    const span = JUZ_SPANS.find((candidate) => candidate.number === juz);
    if (!span) {
      return { juz, percent: 0 };
    }
    const size = span.last - span.first + 1;
    let inside = 0;
    for (const range of merged) {
      const first = Math.max(globalIndex(range.surah, range.fromAyah), span.first);
      const last = Math.min(globalIndex(range.surah, range.toAyah), span.last);
      if (last >= first) {
        inside += last - first + 1;
      }
    }
    return { juz, percent: Math.round((inside * 1000) / size) / 10 };
  });
}

/** The exam kind a Hifz certificate needs. */
export function examKindFor(kind: CertificateKind): HifzExamKind | null {
  if (kind === 'HIFZ_JUZ') {
    return 'JUZ';
  }
  return kind === 'HIFZ_COMPLETE' ? 'COMPLETE' : null;
}
