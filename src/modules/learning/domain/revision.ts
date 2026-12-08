import type { LessonType, RevisionCycle, RevisionScope } from '../../../generated/prisma/enums.js';
import { type AyahRange, globalIndex, JUZ_SPANS } from './quran.js';

/** The revision cycle a passed lesson counts towards (PRD §13: Sabqi, Manzil, Dohrai). */
export function cycleFor(lessonType: LessonType | null): RevisionCycle | null {
  switch (lessonType) {
    case 'SABQI':
      return 'SABQI';
    case 'MANZIL':
      return 'MANZIL';
    case 'REVISION':
      return 'DOHRAI';
    default:
      return null;
  }
}

/** Default interval per cycle, in days, when the Ustad does not give one. */
export const DEFAULT_INTERVAL_DAYS: Readonly<Record<RevisionCycle, number>> = {
  SABQI: 1,
  MANZIL: 7,
  DOHRAI: 30,
};

export interface TrackRef {
  readonly scope: RevisionScope;
  readonly reference: number;
}

/** True when a revised range touches the track's Juz or Surah. */
export function trackCovers(track: TrackRef, range: AyahRange): boolean {
  if (track.scope === 'SURAH') {
    return track.reference === range.surah;
  }
  const span = JUZ_SPANS.find((juz) => juz.number === track.reference);
  if (!span) {
    return false;
  }
  const first = globalIndex(range.surah, range.fromAyah);
  const last = globalIndex(range.surah, range.toAyah);
  return first <= span.last && last >= span.first;
}

export type DueState = 'OVERDUE' | 'DUE_TODAY' | 'UPCOMING';

export function dueState(nextDueOn: string, today: string): DueState {
  if (nextDueOn < today) {
    return 'OVERDUE';
  }
  return nextDueOn === today ? 'DUE_TODAY' : 'UPCOMING';
}

/** Whole days a due date is late by; 0 when not late. */
export function daysOverdue(nextDueOn: string, today: string): number {
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${nextDueOn}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

export interface RevisedRange extends AyahRange {
  readonly recordedAt: Date;
}

/** When each Surah and Juz was last revised, from passed revision ranges. */
export function lastRevised(records: readonly RevisedRange[]): {
  surahs: Map<number, Date>;
  juz: Map<number, Date>;
} {
  const surahs = new Map<number, Date>();
  const juz = new Map<number, Date>();
  const later = (map: Map<number, Date>, key: number, at: Date) => {
    const current = map.get(key);
    if (!current || current < at) {
      map.set(key, at);
    }
  };
  for (const record of records) {
    later(surahs, record.surah, record.recordedAt);
    for (const span of JUZ_SPANS) {
      if (trackCovers({ scope: 'JUZ', reference: span.number }, record)) {
        later(juz, span.number, record.recordedAt);
      }
    }
  }
  return { surahs, juz };
}
