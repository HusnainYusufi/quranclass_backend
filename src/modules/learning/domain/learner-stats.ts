import type { SessionStatus } from '../../../generated/prisma/enums.js';

export interface SessionFact {
  readonly status: SessionStatus;
  readonly startsAt: Date;
}

const ATTENDED: ReadonlySet<SessionStatus> = new Set(['COMPLETED', 'INTERRUPTED']);
/** The learner was expected and did not come. Ustad no-shows never count against them. */
const ABSENT: ReadonlySet<SessionStatus> = new Set(['STUDENT_NO_SHOW', 'BOTH_ABSENT']);

export interface AttendanceStats {
  readonly attended: number;
  readonly completed: number;
  readonly studentNoShows: number;
  readonly bothAbsent: number;
  readonly ustadNoShows: number;
  /** attended ÷ (attended + learner absences), in basis points; null with no data. */
  readonly attendanceRateBp: number | null;
  /** Attended classes in a row, counting back from the latest finalized class. */
  readonly currentStreak: number;
  readonly longestStreak: number;
}

/** Per-learner attendance from finalized classes (PRD §15: attendance and streak). */
export function attendanceStats(sessions: readonly SessionFact[]): AttendanceStats {
  const ordered = [...sessions].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  let attended = 0;
  let completed = 0;
  let studentNoShows = 0;
  let bothAbsent = 0;
  let ustadNoShows = 0;
  let streak = 0;
  let longest = 0;
  for (const session of ordered) {
    if (ATTENDED.has(session.status)) {
      attended += 1;
      if (session.status === 'COMPLETED') {
        completed += 1;
      }
      streak += 1;
      longest = Math.max(longest, streak);
    } else if (ABSENT.has(session.status)) {
      if (session.status === 'STUDENT_NO_SHOW') {
        studentNoShows += 1;
      } else {
        bothAbsent += 1;
      }
      streak = 0;
    } else if (session.status === 'USTAD_NO_SHOW') {
      ustadNoShows += 1;
    }
  }
  const counted = attended + studentNoShows + bothAbsent;
  return {
    attended,
    completed,
    studentNoShows,
    bothAbsent,
    ustadNoShows,
    attendanceRateBp: counted === 0 ? null : Math.round((attended * 10_000) / counted),
    currentStreak: streak,
    longestStreak: longest,
  };
}

export interface AssessmentFact {
  readonly submittedAt: Date;
  readonly recitationMistakes: number;
  readonly tajweedMistakes: number;
  readonly hesitations: number;
  readonly teacherPrompts: number;
  /** Unique ayah-level mistakes recorded in the assessment. */
  readonly mistakeCount: number;
}

export interface TrendPoint {
  /** Monday of the week, `YYYY-MM-DD` (UTC). */
  readonly weekStart: string;
  readonly assessments: number;
  readonly recitationMistakes: number | null;
  readonly tajweedMistakes: number | null;
  readonly hesitations: number | null;
  readonly teacherPrompts: number | null;
  readonly uniqueMistakes: number;
}

function mondayOf(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const offset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - offset);
  return day.toISOString().slice(0, 10);
}

const oneDecimal = (value: number) => Math.round(value * 10) / 10;

/**
 * Average observation counts per week over the last `weeks` weeks, oldest
 * first. Observation counters and unique ayah mistakes are kept apart.
 */
export function mistakeTrend(
  assessments: readonly AssessmentFact[],
  weeks: number,
  now: Date,
): TrendPoint[] {
  const points: TrendPoint[] = [];
  const thisWeek = mondayOf(now);
  for (let index = weeks - 1; index >= 0; index -= 1) {
    const start = new Date(`${thisWeek}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - index * 7);
    const weekStart = start.toISOString().slice(0, 10);
    const inWeek = assessments.filter((a) => mondayOf(a.submittedAt) === weekStart);
    const avg = (pick: (a: AssessmentFact) => number) =>
      inWeek.length === 0
        ? null
        : oneDecimal(inWeek.reduce((sum, a) => sum + pick(a), 0) / inWeek.length);
    points.push({
      weekStart,
      assessments: inWeek.length,
      recitationMistakes: avg((a) => a.recitationMistakes),
      tajweedMistakes: avg((a) => a.tajweedMistakes),
      hesitations: avg((a) => a.hesitations),
      teacherPrompts: avg((a) => a.teacherPrompts),
      uniqueMistakes: inWeek.reduce((sum, a) => sum + a.mistakeCount, 0),
    });
  }
  return points;
}

export interface MistakeFact {
  readonly surahNumber: number;
  readonly ayahNumber: number;
  readonly kind: string;
  readonly at: Date;
}

export interface MistakeHotspot {
  readonly surahNumber: number;
  readonly ayahNumber: number;
  readonly count: number;
  readonly kinds: string[];
  readonly lastAt: Date;
}

/** Ayahs with repeated mistakes, most frequent first. */
export function mistakeHotspots(mistakes: readonly MistakeFact[], limit: number): MistakeHotspot[] {
  const byAyah = new Map<
    string,
    { surahNumber: number; ayahNumber: number; count: number; kinds: Set<string>; lastAt: Date }
  >();
  for (const mistake of mistakes) {
    const key = `${mistake.surahNumber}:${mistake.ayahNumber}`;
    const current = byAyah.get(key);
    if (current) {
      current.count += 1;
      current.kinds.add(mistake.kind);
      if (current.lastAt < mistake.at) {
        current.lastAt = mistake.at;
      }
    } else {
      byAyah.set(key, {
        surahNumber: mistake.surahNumber,
        ayahNumber: mistake.ayahNumber,
        count: 1,
        kinds: new Set([mistake.kind]),
        lastAt: mistake.at,
      });
    }
  }
  return [...byAyah.values()]
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.lastAt.getTime() - a.lastAt.getTime() ||
        a.surahNumber - b.surahNumber ||
        a.ayahNumber - b.ayahNumber,
    )
    .slice(0, limit)
    .map((entry) => ({ ...entry, kinds: [...entry.kinds].sort() }));
}
