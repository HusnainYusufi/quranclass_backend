// Lists API problem codes that have no portal translation, per language.
//
//   node scripts/dev/missing-problem-codes.mjs [portal-dir] [--json]
//
// Codes are read from the backend source: the first argument of every
// `new <Something>Error('code', ...)` and the `code: '...'` literals under
// src/common, including both codes of `new XError(cond ? 'a' : 'b', ...)`.
// Codes built at run time or passed through helpers are not seen: check
// those by hand (for example `refuse([...])` in the staff use cases).
// Translations are the `problems` namespace of the portal's
// messages/<locale>.json merged with every messages/<locale>/*.json part, as
// src/i18n/request.ts does. The portal defaults to ../quranclass_portal.
// Exits 1 when any code is missing, so it can run in CI.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const PORTAL = resolve(args.find((arg) => !arg.startsWith('--')) ?? join(ROOT, '../quranclass_portal'));
const LOCALES = ['en', 'ur'];
const CODE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== 'generated' && name !== 'node_modules') walk(path, out);
    } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
      out.push(path);
    }
  }
  return out;
}

function backendCodes() {
  const codes = new Map(); // code -> first file that raises it
  const raised = /new\s+\w*Error\(\s*['"]([^'"]+)['"]/g;
  // `new XError(cond ? 'a-code' : 'b-code', ...)`
  const ternary = /new\s+\w*Error\(\s*[^'"(),]+\?\s*['"]([^'"]+)['"]\s*:\s*['"]([^'"]+)['"]/g;
  const literal = /\bcode:\s*['"]([^'"]+)['"]/g;
  for (const file of walk(join(ROOT, 'src'))) {
    const text = readFileSync(file, 'utf8');
    const patterns = file.includes(join('src', 'common')) ? [raised, ternary, literal] : [raised, ternary];
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        for (const code of match.slice(1)) {
          if (code && CODE.test(code) && code.includes('-') && !codes.has(code)) {
            codes.set(code, file.slice(ROOT.length + 1));
          }
        }
      }
    }
  }
  return codes;
}

function portalProblems(locale) {
  const files = [join(PORTAL, 'messages', `${locale}.json`)];
  const partsDir = join(PORTAL, 'messages', locale);
  if (existsSync(partsDir)) {
    for (const name of readdirSync(partsDir).sort()) {
      if (name.endsWith('.json')) files.push(join(partsDir, name));
    }
  }
  const keys = new Set();
  for (const file of files) {
    const problems = JSON.parse(readFileSync(file, 'utf8')).problems ?? {};
    for (const key of Object.keys(problems)) keys.add(key);
  }
  return keys;
}

if (!existsSync(join(PORTAL, 'messages'))) {
  console.error(`No portal messages at ${PORTAL}. Pass the portal directory as the first argument.`);
  process.exit(2);
}

const codes = backendCodes();
const report = Object.fromEntries(
  LOCALES.map((locale) => {
    const known = portalProblems(locale);
    return [locale, [...codes.keys()].filter((code) => !known.has(code)).sort()];
  }),
);

if (asJson) {
  console.log(JSON.stringify({ total: codes.size, missing: report }, null, 2));
} else {
  console.log(`${codes.size} problem codes in the API source.`);
  for (const locale of LOCALES) {
    console.log(`\n${locale}: ${report[locale].length} missing`);
    for (const code of report[locale]) console.log(`  ${code.padEnd(40)} ${codes.get(code)}`);
  }
}
process.exit(LOCALES.some((locale) => report[locale].length > 0) ? 1 : 0);
