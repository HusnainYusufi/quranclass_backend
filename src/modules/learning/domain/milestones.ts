import type { CertificateKind } from '../../../generated/prisma/enums.js';
import { mergeRanges } from './ayah-ranges.js';
import { type AyahRange, globalIndex, JUZ_SPANS, surah } from './quran.js';

export type MilestoneKind =
  | 'CLASSES_ATTENDED'
  | 'SURAH_MEMORIZED'
  | 'JUZ_MEMORIZED'
  | 'QAIDA_LESSON_MASTERED'
  | 'TAJWEED_TOPIC_MASTERED'
  | 'CERTIFICATE_ISSUED';

export interface Milestone {
  readonly kind: MilestoneKind;
  /** Count, Surah or Juz number, Qaida lesson; null when `label` names it. */
  readonly value: number | null;
  /** Tajweed topic key or certificate kind. */
  readonly label: string | null;
  readonly at: Date;
}

/** Attended-class counts that earn a milestone. */
export const CLASS_THRESHOLDS = [1, 10, 25, 50, 100, 200, 300, 500] as const;

export interface MilestoneInput {
  /** Start times of attended classes. */
  readonly attended: readonly Date[];
  readonly memorized: readonly (AyahRange & { readonly recordedAt: Date })[];
  readonly skillsMastered: readonly {
    readonly track: 'QAIDA' | 'TAJWEED';
    readonly unit: string;
    readonly at: Date;
  }[];
  readonly certificates: readonly { readonly kind: CertificateKind; readonly issuedAt: Date }[];
}

function covered(merged: readonly AyahRange[], first: number, last: number): boolean {
  let position = first;
  while (position <= last) {
    const span = merged.find(
      (range) =>
        position >= globalIndex(range.surah, range.fromAyah) &&
        position <= globalIndex(range.surah, range.toAyah),
    );
    if (!span) {
      return false;
    }
    position = globalIndex(span.surah, span.toAyah) + 1;
  }
  return true;
}

/**
 * Milestones from the learner's history (PRD §15), newest first: class
 * counts, each Surah and Juz the first time it is fully memorized, mastered
 * Qaida lessons and Tajweed topics, and issued certificates.
 */
export function milestones(input: MilestoneInput): Milestone[] {
  const result: Milestone[] = [];
  const attended = [...input.attended].sort((a, b) => a.getTime() - b.getTime());
  for (const threshold of CLASS_THRESHOLDS) {
    const at = attended[threshold - 1];
    if (at) {
      result.push({ kind: 'CLASSES_ATTENDED', value: threshold, label: null, at });
    }
  }

  const ordered = [...input.memorized].sort(
    (a, b) => a.recordedAt.getTime() - b.recordedAt.getTime(),
  );
  let merged: AyahRange[] = [];
  const surahsDone = new Set<number>();
  const juzDone = new Set<number>();
  for (const record of ordered) {
    merged = mergeRanges([...merged, record]);
    const meta = surah(record.surah);
    if (
      meta &&
      !surahsDone.has(record.surah) &&
      covered(merged, globalIndex(record.surah, 1), globalIndex(record.surah, meta.ayahCount))
    ) {
      surahsDone.add(record.surah);
      result.push({
        kind: 'SURAH_MEMORIZED',
        value: record.surah,
        label: null,
        at: record.recordedAt,
      });
    }
    for (const span of JUZ_SPANS) {
      if (!juzDone.has(span.number) && covered(merged, span.first, span.last)) {
        juzDone.add(span.number);
        result.push({
          kind: 'JUZ_MEMORIZED',
          value: span.number,
          label: null,
          at: record.recordedAt,
        });
      }
    }
  }

  const seen = new Set<string>();
  for (const skill of [...input.skillsMastered].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const key = `${skill.track}:${skill.unit}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(
      skill.track === 'QAIDA'
        ? { kind: 'QAIDA_LESSON_MASTERED', value: Number(skill.unit), label: null, at: skill.at }
        : { kind: 'TAJWEED_TOPIC_MASTERED', value: null, label: skill.unit, at: skill.at },
    );
  }

  for (const certificate of input.certificates) {
    result.push({
      kind: 'CERTIFICATE_ISSUED',
      value: null,
      label: certificate.kind,
      at: certificate.issuedAt,
    });
  }
  return result.sort((a, b) => b.at.getTime() - a.at.getTime());
}
