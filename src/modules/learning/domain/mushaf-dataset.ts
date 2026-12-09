/**
 * Validation of a licensed Mushaf dataset before import (PRD §13). Quranic
 * text is never typed by hand: scripts/quran/import-mushaf.ts reads the
 * licensed file, runs these checks and writes SQL for an IMPORTED edition,
 * which an academic supervisor must verify before learners see it.
 *
 * Dependency-free on purpose: the import script loads this file directly.
 */

export interface DatasetEdition {
  key: string;
  name: string;
  nameUr?: string | null;
  script: string;
  linesPerPage?: number | null;
  sourceName: string;
  licence: string;
}

export interface DatasetPage {
  page: number;
  startSurah: number;
  startAyah: number;
  endSurah: number;
  endAyah: number;
}

export interface DatasetAyah {
  surah: number;
  ayah: number;
  text: string;
  page: number;
  juz: number;
  hizb?: number | null;
}

export interface MushafDataset {
  edition: DatasetEdition;
  pages: DatasetPage[];
  ayahs: DatasetAyah[];
}

export interface SurahCount {
  readonly number: number;
  readonly ayahCount: number;
}

export interface JuzStartRef {
  readonly number: number;
  readonly startSurah: number;
  readonly startAyah: number;
}

export const QURAN_SCRIPTS = ['UTHMANI', 'INDO_PAK'] as const;
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ERRORS = 50;

/** C0 control characters other than tab and line breaks, and DEL. */
function hasControlCharacter(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) {
      return true;
    }
  }
  return false;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * Every problem found (at most 50), or an empty list when the dataset is
 * complete and consistent with the surah ayah counts and juz boundaries.
 */
export function validateMushafDataset(
  dataset: MushafDataset,
  surahs: readonly SurahCount[],
  juzStarts: readonly JuzStartRef[],
): string[] {
  const errors: string[] = [];
  const add = (message: string) => {
    if (errors.length < MAX_ERRORS) {
      errors.push(message);
    }
  };
  const edition = dataset?.edition;
  if (!edition || typeof edition !== 'object') {
    return ['edition is missing'];
  }
  if (typeof edition.key !== 'string' || !KEY.test(edition.key) || edition.key.length > 60) {
    add('edition.key must be lower-case words joined by dashes, at most 60 characters');
  }
  if (typeof edition.name !== 'string' || !edition.name.trim()) {
    add('edition.name is required');
  }
  if (!(QURAN_SCRIPTS as readonly string[]).includes(edition.script)) {
    add(`edition.script must be one of ${QURAN_SCRIPTS.join(', ')}`);
  }
  if (typeof edition.sourceName !== 'string' || !edition.sourceName.trim()) {
    add('edition.sourceName (the licensed source) is required');
  }
  if (typeof edition.licence !== 'string' || !edition.licence.trim()) {
    add('edition.licence (licence name or agreement reference) is required');
  }
  if (
    edition.linesPerPage !== null &&
    edition.linesPerPage !== undefined &&
    !isPositiveInt(edition.linesPerPage)
  ) {
    add('edition.linesPerPage must be a positive whole number');
  }

  // Global positions: surah n, ayah a sits at offsets[n - 1] + a.
  const offsets: number[] = [0];
  for (const surah of surahs) {
    offsets.push((offsets.at(-1) ?? 0) + surah.ayahCount);
  }
  const total = offsets.at(-1) ?? 0;
  const position = (surah: number, ayah: number) => (offsets[surah - 1] ?? 0) + ayah;
  const validRef = (surah: number, ayah: number) =>
    isPositiveInt(surah) &&
    isPositiveInt(ayah) &&
    surah <= surahs.length &&
    ayah <= (surahs[surah - 1]?.ayahCount ?? 0);
  const juzAt = (pos: number) => {
    let current = 1;
    for (const juz of juzStarts) {
      if (position(juz.startSurah, juz.startAyah) <= pos) {
        current = juz.number;
      }
    }
    return current;
  };

  const pages = Array.isArray(dataset.pages) ? [...dataset.pages] : [];
  if (pages.length === 0) {
    add('pages are missing');
  }
  pages.sort((a, b) => a.page - b.page);
  let expectedNext = 1;
  const pageSpans = new Map<number, { first: number; last: number }>();
  for (const [index, page] of pages.entries()) {
    if (page.page !== index + 1) {
      add(
        `pages must be numbered 1 to ${pages.length} without gaps; found page ${page.page} at position ${index + 1}`,
      );
      break;
    }
    if (!validRef(page.startSurah, page.startAyah) || !validRef(page.endSurah, page.endAyah)) {
      add(`page ${page.page} has an invalid surah or ayah reference`);
      continue;
    }
    const first = position(page.startSurah, page.startAyah);
    const last = position(page.endSurah, page.endAyah);
    if (first > last) {
      add(`page ${page.page} ends before it starts`);
      continue;
    }
    if (first !== expectedNext) {
      add(`page ${page.page} should start at global ayah ${expectedNext}, not ${first}`);
    }
    expectedNext = last + 1;
    pageSpans.set(page.page, { first, last });
  }
  if (pages.length > 0 && expectedNext !== total + 1) {
    add(`pages cover ayahs 1 to ${expectedNext - 1}; the Quran has ${total}`);
  }

  const ayahs = Array.isArray(dataset.ayahs) ? dataset.ayahs : [];
  if (ayahs.length !== total) {
    add(`expected ${total} ayahs, found ${ayahs.length}`);
  }
  const seen = new Set<number>();
  for (const ayah of ayahs) {
    if (!validRef(ayah.surah, ayah.ayah)) {
      add(`invalid reference ${ayah.surah}:${ayah.ayah}`);
      continue;
    }
    const pos = position(ayah.surah, ayah.ayah);
    if (seen.has(pos)) {
      add(`duplicate ayah ${ayah.surah}:${ayah.ayah}`);
    }
    seen.add(pos);
    if (typeof ayah.text !== 'string' || !ayah.text.trim()) {
      add(`ayah ${ayah.surah}:${ayah.ayah} has no text`);
    } else if (ayah.text !== ayah.text.trim()) {
      add(`ayah ${ayah.surah}:${ayah.ayah} has leading or trailing whitespace`);
    } else if (hasControlCharacter(ayah.text)) {
      add(`ayah ${ayah.surah}:${ayah.ayah} contains a control character`);
    }
    const span = pageSpans.get(ayah.page);
    if (!span || pos < span.first || pos > span.last) {
      add(`ayah ${ayah.surah}:${ayah.ayah} is on page ${ayah.page}, which does not hold it`);
    }
    if (ayah.juz !== juzAt(pos)) {
      add(`ayah ${ayah.surah}:${ayah.ayah} is in juz ${juzAt(pos)}, not ${ayah.juz}`);
    }
    if (
      ayah.hizb !== null &&
      ayah.hizb !== undefined &&
      (!isPositiveInt(ayah.hizb) || ayah.hizb > 60)
    ) {
      add(`ayah ${ayah.surah}:${ayah.ayah} has an invalid hizb`);
    }
  }
  if (ayahs.length === total && seen.size !== total) {
    add('some ayahs are missing');
  }
  return errors;
}
