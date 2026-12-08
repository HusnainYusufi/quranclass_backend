/**
 * Imports a licensed Mushaf dataset as an IMPORTED edition (PRD §13).
 *
 * Quranic text is never typed by hand. This script reads a dataset file from
 * a licensed source, checks it against the Hafs count (surah ayah totals,
 * juz boundaries, contiguous pages) and writes SQL. An academic supervisor
 * then verifies the edition in the admin portal before learners see it.
 *
 * Usage (Node 26 runs TypeScript directly):
 *   node scripts/quran/import-mushaf.ts --file <dataset.json> [--out <file.sql>] [--replace] [--dry-run]
 *   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <file.sql>
 *
 * --dry-run   validate only; write no SQL.
 * --replace   delete an existing edition with the same key first (its pages and
 *             text go with it). The new copy is IMPORTED and must be verified again.
 *
 * The dataset file is JSON: { edition, pages, ayahs } as described by
 * src/modules/learning/domain/mushaf-dataset.ts.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  type MushafDataset,
  validateMushafDataset,
} from '../../src/modules/learning/domain/mushaf-dataset.ts';
import { JUZ_STARTS, SURAHS } from '../../src/modules/learning/domain/quran-data.ts';

const BATCH = 500;

const { values } = parseArgs({
  options: {
    file: { type: 'string' },
    out: { type: 'string' },
    replace: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
});

if (!values.file) {
  console.error(
    'Usage: node scripts/quran/import-mushaf.ts --file <dataset.json> [--out <file.sql>] [--replace] [--dry-run]',
  );
  process.exit(2);
}

let dataset: MushafDataset;
try {
  dataset = JSON.parse(readFileSync(values.file, 'utf8')) as MushafDataset;
} catch (error) {
  console.error(`Could not read ${values.file}: ${(error as Error).message}`);
  process.exit(1);
}

const errors = validateMushafDataset(dataset, SURAHS, JUZ_STARTS);
if (errors.length > 0) {
  console.error(`The dataset is not importable (${errors.length} problem(s), showing up to 50):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

const { edition, pages, ayahs } = dataset;
console.error(
  `Valid: edition "${edition.key}" (${edition.script}), ${pages.length} pages, ${ayahs.length} ayahs.`,
);
if (values['dry-run']) process.exit(0);

/** UUID v7: 48-bit millisecond time, version and variant bits, random rest. */
function uuidv7(): string {
  const bytes = randomBytes(16);
  const now = BigInt(Date.now());
  for (let i = 0; i < 6; i += 1) bytes[i] = Number((now >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A standard SQL string literal (standard_conforming_strings is on by default). */
const text = (value: string | null | undefined) =>
  value == null ? 'NULL' : `'${value.replaceAll("'", "''")}'`;
const int = (value: number | null | undefined) =>
  value == null ? 'NULL' : String(Math.trunc(value));

const id = uuidv7();
const lines: string[] = ['BEGIN;'];
if (values.replace) {
  lines.push(`DELETE FROM "mushaf_editions" WHERE "key" = ${text(edition.key)};`);
}
lines.push(
  `INSERT INTO "mushaf_editions" ("id", "key", "name", "name_ur", "script", "lines_per_page", "page_count", "source_name", "licence", "status", "imported_at", "updated_at") VALUES (` +
    [
      text(id),
      text(edition.key),
      text(edition.name.trim()),
      text(edition.nameUr?.trim() || null),
      `${text(edition.script)}::"QuranScript"`,
      int(edition.linesPerPage),
      int(pages.length),
      text(edition.sourceName.trim()),
      text(edition.licence.trim()),
      `'IMPORTED'::"MushafStatus"`,
      'CURRENT_TIMESTAMP',
      'CURRENT_TIMESTAMP',
    ].join(', ') +
    ');',
);

for (let i = 0; i < pages.length; i += BATCH) {
  const rows = pages
    .slice(i, i + BATCH)
    .map(
      (p) =>
        `(${text(id)}, ${int(p.page)}, ${int(p.startSurah)}, ${int(p.startAyah)}, ${int(p.endSurah)}, ${int(p.endAyah)})`,
    );
  lines.push(
    `INSERT INTO "mushaf_pages" ("edition_id", "page", "start_surah", "start_ayah", "end_surah", "end_ayah") VALUES\n${rows.join(',\n')};`,
  );
}

for (let i = 0; i < ayahs.length; i += BATCH) {
  const rows = ayahs
    .slice(i, i + BATCH)
    .map(
      (a) =>
        `(${text(id)}, ${int(a.surah)}, ${int(a.ayah)}, ${text(a.text)}, ${int(a.page)}, ${int(a.juz)}, ${int(a.hizb)})`,
    );
  lines.push(
    `INSERT INTO "ayah_texts" ("edition_id", "surah", "ayah", "text", "page", "juz", "hizb") VALUES\n${rows.join(',\n')};`,
  );
}
lines.push('COMMIT;', '');

const sql = lines.join('\n');
if (values.out) {
  writeFileSync(values.out, sql, 'utf8');
  console.error(
    `Wrote ${values.out}. Apply with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f ${values.out}`,
  );
} else {
  process.stdout.write(sql);
}
