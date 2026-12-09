#!/usr/bin/env node
// Generates docs/ERD.md (Mermaid entity-relationship diagrams) from the Prisma
// schema, one diagram per module file, so the ERD never drifts from the code.
//
//   pnpm docs:erd          write docs/ERD.md
//   pnpm docs:erd:check    exit 1 if docs/ERD.md is out of date (CI)
//
// Lines are Prisma relations (real foreign keys). Modules talk through
// facades, so many cross-module links are plain id columns without a Prisma
// relation: those columns are marked "ref" in the attribute comment.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const schemaDir = join(root, 'prisma', 'schema');
const outFile = join(root, 'docs', 'ERD.md');
const check = process.argv.includes('--check');

const SCALARS = new Set([
  'String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes',
]);

/** Removes // comments (including /// docs) outside string literals. */
function stripComments(line) {
  let inString = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"' && line[i - 1] !== '\\') inString = !inString;
    if (!inString && char === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

function parseFile(text) {
  const models = [];
  const enums = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComments(raw).trim();
    if (!line) continue;
    const open = /^(model|enum|view|type)\s+(\w+)\s*\{$/.exec(line);
    if (open) {
      current = { kind: open[1], name: open[2], fields: [], uniques: [] };
      (open[1] === 'enum' ? enums : models).push(current);
      continue;
    }
    if (line === '}') {
      current = null;
      continue;
    }
    if (!current || current.kind === 'enum') continue;
    if (line.startsWith('@@')) {
      const unique = /^@@(?:unique|id)\(\s*(?:fields:\s*)?\[([^\]]*)\]/.exec(line);
      if (unique) current.uniques.push(unique[1].split(',').map((item) => item.trim()));
      continue;
    }
    const field = /^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(line);
    if (!field) continue;
    const [, name, type, list, optional, rest] = field;
    const relation = /@relation\(([^)]*)\)/.exec(rest);
    const fkFields = relation ? /fields:\s*\[([^\]]*)\]/.exec(relation[1]) : null;
    current.fields.push({
      name,
      type,
      list: Boolean(list),
      optional: Boolean(optional),
      id: /@id\b/.test(rest),
      unique: /@unique\b/.test(rest),
      uuid: /@db\.Uuid\b/.test(rest),
      fkFields: fkFields ? fkFields[1].split(',').map((item) => item.trim()) : null,
    });
  }
  return { models, enums };
}

const files = readdirSync(schemaDir)
  .filter((file) => file.endsWith('.prisma'))
  .sort();
const parsed = files.map((file) => ({
  file,
  ...parseFile(readFileSync(join(schemaDir, file), 'utf8')),
}));
const modelNames = new Set(parsed.flatMap((entry) => entry.models.map((model) => model.name)));

function attributeLines(model) {
  const fkColumns = new Set(
    model.fields.filter((field) => field.fkFields).flatMap((field) => field.fkFields),
  );
  const lines = [];
  for (const field of model.fields) {
    if (modelNames.has(field.type)) continue; // relation fields become lines
    const keys = [];
    if (field.id) keys.push('PK');
    if (fkColumns.has(field.name)) keys.push('FK');
    if (field.unique) keys.push('UK');
    const notes = [];
    if (field.optional) notes.push('nullable');
    if (!fkColumns.has(field.name) && !field.id && field.uuid && /Id$/.test(field.name)) {
      notes.push('ref');
    }
    if (!SCALARS.has(field.type)) notes.push('enum');
    const type = `${field.type}${field.list ? '[]' : ''}`;
    lines.push(
      `    ${type} ${field.name}${keys.length ? ` ${keys.join(',')}` : ''}${
        notes.length ? ` "${notes.join(', ')}"` : ''
      }`,
    );
  }
  return lines;
}

function relationLines(model) {
  const lines = [];
  for (const field of model.fields) {
    if (!field.fkFields || !modelNames.has(field.type)) continue;
    const single =
      field.fkFields.length === 1 &&
      model.fields.some((candidate) => candidate.name === field.fkFields[0] && candidate.unique);
    const compound = model.uniques.some(
      (unique) =>
        unique.length === field.fkFields.length &&
        unique.every((column) => field.fkFields.includes(column)),
    );
    const parent = field.optional ? '|o' : '||';
    const child = single || compound ? 'o|' : 'o{';
    lines.push(`  ${field.type} ${parent}--${child} ${model.name} : "${field.name}"`);
  }
  return lines;
}

const sections = parsed
  .filter((entry) => entry.models.length > 0)
  .map((entry) => {
    const body = [];
    for (const model of entry.models) {
      body.push(`  ${model.name} {`, ...attributeLines(model), '  }');
    }
    for (const model of entry.models) body.push(...relationLines(model));
    const enums = entry.enums.map((item) => `\`${item.name}\``).join(', ');
    return [
      `## ${entry.file.replace(/\.prisma$/, '')}`,
      '',
      `Source: \`prisma/schema/${entry.file}\`.${enums ? ` Enums: ${enums}.` : ''}`,
      '',
      '```mermaid',
      'erDiagram',
      ...body,
      '```',
      '',
    ].join('\n');
  });

const output = [
  '# Data model (ERD)',
  '',
  '<!-- Generated by scripts/ops/generate-erd.mjs from prisma/schema. Do not edit by hand: run `pnpm docs:erd`. -->',
  '',
  'One diagram per module. Lines are foreign keys declared as Prisma relations; a line to an entity drawn without attributes points into another module. Attribute notes: `nullable`; `ref` marks an id column that links to another module without a database foreign key (modules talk through facades, ARCHITECTURE §4.2); `enum` marks an enum type defined in the same module or in `schema.prisma`. Constraints that Prisma cannot express (exclusion constraints against double booking, partial indexes, checks) live in the SQL migrations under `prisma/migrations/`.',
  '',
  ...sections,
].join('\n');

if (check) {
  let current = '';
  try {
    current = readFileSync(outFile, 'utf8');
  } catch {
    // Missing file counts as out of date.
  }
  if (current !== output) {
    console.error('docs/ERD.md is out of date: run `pnpm docs:erd` and commit the result.');
    process.exit(1);
  }
  console.log('docs/ERD.md is up to date.');
} else {
  writeFileSync(outFile, output);
  console.log(`Wrote ${outFile} (${modelNames.size} models).`);
}
