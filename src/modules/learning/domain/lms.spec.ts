import { describe, expect, it } from 'vitest';
import { InvalidInputError, InvalidStateError } from '../../../common/errors/domain-error.js';
import { assertOpen, decideExam, examJuz, examKindFor, juzCoverage } from './hifz-exam.js';
import { attendanceStats, mistakeHotspots, mistakeTrend } from './learner-stats.js';
import { CLASS_THRESHOLDS, milestones } from './milestones.js';
import { progressKindFor, skillFor, summarizeSkills } from './progress.js';
import { JUZ_SPANS } from './quran.js';
import { cycleFor, daysOverdue, dueState, lastRevised, trackCovers } from './revision.js';
import { isTajweedTopic, TAJWEED_TOPICS } from './tajweed.js';

const at = (iso: string) => new Date(iso);

describe('Qaida and Tajweed skills (PRD §13, §15)', () => {
  it('tracks Qaida as a skill, never as Quran reading progress', () => {
    expect(progressKindFor('QAIDA_LESSON')).toBeNull();
    expect(
      skillFor({
        lessonType: 'QAIDA_LESSON',
        result: 'PASSED',
        qaidaLesson: 7,
        tajweedTopic: null,
      }),
    ).toEqual({ track: 'QAIDA', unit: '7', status: 'MASTERED' });
  });

  it('records a Tajweed topic as practising until passed', () => {
    expect(
      skillFor({
        lessonType: 'TAJWEED',
        result: 'REPEAT_PARTIAL',
        qaidaLesson: null,
        tajweedTopic: 'qalqalah',
      }),
    ).toEqual({ track: 'TAJWEED', unit: 'qalqalah', status: 'PRACTISING' });
  });

  it('records nothing without a result or a unit', () => {
    expect(
      skillFor({ lessonType: 'QAIDA_LESSON', result: null, qaidaLesson: 3, tajweedTopic: null }),
    ).toBeNull();
    expect(
      skillFor({
        lessonType: 'QAIDA_LESSON',
        result: 'PASSED',
        qaidaLesson: null,
        tajweedTopic: null,
      }),
    ).toBeNull();
    expect(
      skillFor({ lessonType: 'SABAQ', result: 'PASSED', qaidaLesson: 3, tajweedTopic: 'madd' }),
    ).toBeNull();
  });

  it('keeps a unit mastered once mastered, counting attempts', () => {
    const summary = summarizeSkills([
      { track: 'QAIDA', unit: '2', status: 'PRACTISING', recordedAt: at('2026-11-01T10:00:00Z') },
      { track: 'QAIDA', unit: '2', status: 'MASTERED', recordedAt: at('2026-11-03T10:00:00Z') },
      { track: 'QAIDA', unit: '2', status: 'PRACTISING', recordedAt: at('2026-11-05T10:00:00Z') },
      { track: 'QAIDA', unit: '10', status: 'PRACTISING', recordedAt: at('2026-11-06T10:00:00Z') },
    ]);
    expect(summary.map((s) => s.unit)).toEqual(['2', '10']);
    expect(summary[0]).toMatchObject({
      status: 'MASTERED',
      attempts: 3,
      masteredAt: at('2026-11-03T10:00:00Z'),
      lastPractisedAt: at('2026-11-05T10:00:00Z'),
    });
    expect(summary[1]).toMatchObject({ status: 'PRACTISING', masteredAt: null });
  });

  it('knows the Tajweed syllabus topics', () => {
    expect(TAJWEED_TOPICS.length).toBeGreaterThan(5);
    expect(isTajweedTopic('ghunnah')).toBe(true);
    expect(isTajweedTopic('unknown')).toBe(false);
  });
});

describe('revision schedule (PRD §13)', () => {
  it('maps lesson types to revision cycles', () => {
    expect(cycleFor('SABQI')).toBe('SABQI');
    expect(cycleFor('MANZIL')).toBe('MANZIL');
    expect(cycleFor('REVISION')).toBe('DOHRAI');
    expect(cycleFor('SABAQ')).toBeNull();
    expect(cycleFor(null)).toBeNull();
  });

  it('matches a revised range to its Surah or Juz', () => {
    expect(
      trackCovers({ scope: 'SURAH', reference: 67 }, { surah: 67, fromAyah: 1, toAyah: 5 }),
    ).toBe(true);
    expect(
      trackCovers({ scope: 'SURAH', reference: 67 }, { surah: 68, fromAyah: 1, toAyah: 5 }),
    ).toBe(false);
    // Juz 30 starts at 78:1; Juz 29 ends at 77:50.
    expect(
      trackCovers({ scope: 'JUZ', reference: 30 }, { surah: 78, fromAyah: 1, toAyah: 10 }),
    ).toBe(true);
    expect(
      trackCovers({ scope: 'JUZ', reference: 30 }, { surah: 77, fromAyah: 40, toAyah: 50 }),
    ).toBe(false);
    expect(trackCovers({ scope: 'JUZ', reference: 31 }, { surah: 1, fromAyah: 1, toAyah: 7 })).toBe(
      false,
    );
  });

  it('classifies due dates', () => {
    expect(dueState('2026-12-01', '2026-12-08')).toBe('OVERDUE');
    expect(dueState('2026-12-08', '2026-12-08')).toBe('DUE_TODAY');
    expect(dueState('2026-12-09', '2026-12-08')).toBe('UPCOMING');
    expect(daysOverdue('2026-12-01', '2026-12-08')).toBe(7);
    expect(daysOverdue('2026-12-09', '2026-12-08')).toBe(0);
  });

  it('keeps the latest revision per Surah and Juz', () => {
    const { surahs, juz } = lastRevised([
      { surah: 78, fromAyah: 1, toAyah: 40, recordedAt: at('2026-11-01T00:00:00Z') },
      { surah: 78, fromAyah: 1, toAyah: 20, recordedAt: at('2026-11-10T00:00:00Z') },
      { surah: 1, fromAyah: 1, toAyah: 7, recordedAt: at('2026-11-05T00:00:00Z') },
    ]);
    expect(surahs.get(78)).toEqual(at('2026-11-10T00:00:00Z'));
    expect(juz.get(30)).toEqual(at('2026-11-10T00:00:00Z'));
    expect(juz.get(1)).toEqual(at('2026-11-05T00:00:00Z'));
    expect(juz.has(2)).toBe(false);
  });
});

describe('attendance and streaks (PRD §15)', () => {
  it('counts attendance without blaming the learner for Ustad no-shows', () => {
    const stats = attendanceStats([
      { status: 'COMPLETED', startsAt: at('2026-11-01T10:00:00Z') },
      { status: 'STUDENT_NO_SHOW', startsAt: at('2026-11-02T10:00:00Z') },
      { status: 'COMPLETED', startsAt: at('2026-11-03T10:00:00Z') },
      { status: 'USTAD_NO_SHOW', startsAt: at('2026-11-04T10:00:00Z') },
      { status: 'INTERRUPTED', startsAt: at('2026-11-05T10:00:00Z') },
      { status: 'COMPLETED', startsAt: at('2026-11-06T10:00:00Z') },
    ]);
    expect(stats).toMatchObject({
      attended: 4,
      completed: 3,
      studentNoShows: 1,
      ustadNoShows: 1,
      attendanceRateBp: 8000,
      currentStreak: 3,
      longestStreak: 3,
    });
  });

  it('reports no rate without data', () => {
    expect(attendanceStats([]).attendanceRateBp).toBeNull();
  });
});

describe('mistake trend and hotspots (PRD §15)', () => {
  it('averages per Monday week, oldest first', () => {
    const now = at('2026-12-09T12:00:00Z'); // Wednesday; week starts 2026-12-07
    const base = { tajweedMistakes: 0, hesitations: 0, teacherPrompts: 0, mistakeCount: 1 };
    const trend = mistakeTrend(
      [
        { ...base, submittedAt: at('2026-12-07T09:00:00Z'), recitationMistakes: 2 },
        { ...base, submittedAt: at('2026-12-08T09:00:00Z'), recitationMistakes: 3 },
        { ...base, submittedAt: at('2026-11-30T09:00:00Z'), recitationMistakes: 5 },
      ],
      3,
      now,
    );
    expect(trend.map((p) => p.weekStart)).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
    expect(trend[0]).toMatchObject({ assessments: 0, recitationMistakes: null, uniqueMistakes: 0 });
    expect(trend[1]).toMatchObject({ assessments: 1, recitationMistakes: 5 });
    expect(trend[2]).toMatchObject({ assessments: 2, recitationMistakes: 2.5, uniqueMistakes: 2 });
  });

  it('ranks repeated ayah mistakes first', () => {
    const hotspots = mistakeHotspots(
      [
        { surahNumber: 2, ayahNumber: 5, kind: 'TAJWEED', at: at('2026-11-01T00:00:00Z') },
        { surahNumber: 2, ayahNumber: 5, kind: 'WORD', at: at('2026-11-02T00:00:00Z') },
        { surahNumber: 1, ayahNumber: 3, kind: 'WORD', at: at('2026-11-03T00:00:00Z') },
      ],
      5,
    );
    expect(hotspots[0]).toMatchObject({
      surahNumber: 2,
      ayahNumber: 5,
      count: 2,
      kinds: ['TAJWEED', 'WORD'],
      lastAt: at('2026-11-02T00:00:00Z'),
    });
    expect(mistakeHotspots([], 5)).toEqual([]);
  });
});

describe('milestones (PRD §15)', () => {
  it('awards class counts, a completed Surah, skills and certificates, newest first', () => {
    const attended = Array.from({ length: 10 }, (_, i) =>
      at(`2026-10-${String(i + 1).padStart(2, '0')}T10:00:00Z`),
    );
    const result = milestones({
      attended,
      memorized: [
        // Surah 1 has 7 ayahs, completed across two records.
        { surah: 1, fromAyah: 1, toAyah: 4, recordedAt: at('2026-10-20T00:00:00Z') },
        { surah: 1, fromAyah: 5, toAyah: 7, recordedAt: at('2026-10-21T00:00:00Z') },
      ],
      skillsMastered: [
        { track: 'QAIDA', unit: '3', at: at('2026-10-15T00:00:00Z') },
        { track: 'QAIDA', unit: '3', at: at('2026-10-16T00:00:00Z') },
        { track: 'TAJWEED', unit: 'madd', at: at('2026-10-17T00:00:00Z') },
      ],
      certificates: [{ kind: 'TAJWEED_COMPLETION', issuedAt: at('2026-10-25T00:00:00Z') }],
    });
    expect(result.map((m) => m.kind)).toEqual([
      'CERTIFICATE_ISSUED',
      'SURAH_MEMORIZED',
      'TAJWEED_TOPIC_MASTERED',
      'QAIDA_LESSON_MASTERED',
      'CLASSES_ATTENDED',
      'CLASSES_ATTENDED',
    ]);
    expect(result.find((m) => m.kind === 'SURAH_MEMORIZED')).toMatchObject({
      value: 1,
      at: at('2026-10-21T00:00:00Z'),
    });
    expect(result.filter((m) => m.kind === 'CLASSES_ATTENDED').map((m) => m.value)).toEqual([
      10, 1,
    ]);
    expect(CLASS_THRESHOLDS[0]).toBe(1);
  });
});

describe('Hifz completion exams (PRD §15, AC-38)', () => {
  it('examines the chosen Juz, or all 30 for complete Hifz', () => {
    expect(examJuz('JUZ', [30, 29, 30])).toEqual([29, 30]);
    expect(examJuz('COMPLETE', undefined)).toHaveLength(30);
    expect(() => examJuz('JUZ', [])).toThrow(InvalidInputError);
    expect(() => examJuz('JUZ', [31])).toThrow(InvalidInputError);
  });

  it('passes only when every examined Juz passes, with one result each', () => {
    const pass = { score: 90, mistakes: 2, passed: true };
    expect(
      decideExam(
        [29, 30],
        [
          { juz: 29, ...pass },
          { juz: 30, ...pass },
        ],
      ),
    ).toBe('PASSED');
    expect(
      decideExam(
        [29, 30],
        [
          { juz: 29, ...pass },
          { juz: 30, ...pass, passed: false },
        ],
      ),
    ).toBe('FAILED');
    expect(() => decideExam([29, 30], [{ juz: 29, ...pass }])).toThrow(InvalidInputError);
    expect(() =>
      decideExam(
        [29],
        [
          { juz: 29, ...pass },
          { juz: 29, ...pass },
        ],
      ),
    ).toThrow(InvalidInputError);
  });

  it('refuses results once decided or cancelled', () => {
    expect(() => assertOpen('SCHEDULED')).not.toThrow();
    expect(() => assertOpen('PASSED')).toThrow(InvalidStateError);
    expect(() => assertOpen('CANCELLED')).toThrow(InvalidStateError);
  });

  it('measures how much of each Juz is memorized', () => {
    const juz30 = JUZ_SPANS.find((j) => j.number === 30)!;
    const size = juz30.last - juz30.first + 1;
    const [coverage] = juzCoverage([{ surah: 114, fromAyah: 1, toAyah: 6 }], [30]);
    expect(coverage).toEqual({ juz: 30, percent: Math.round((6 * 1000) / size) / 10 });
    expect(juzCoverage([], [1])).toEqual([{ juz: 1, percent: 0 }]);
  });

  it('links Hifz certificates to their exam kind', () => {
    expect(examKindFor('HIFZ_JUZ')).toBe('JUZ');
    expect(examKindFor('HIFZ_COMPLETE')).toBe('COMPLETE');
    expect(examKindFor('TAJWEED_COMPLETION')).toBeNull();
  });
});
