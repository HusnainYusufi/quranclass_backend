#!/usr/bin/env node
// Renders the production Keycloak realm import (docs/ops/deployment.md, "Keycloak").
//
//   node scripts/ops/render-keycloak-realm.mjs \
//     --env-file deploy/env/keycloak-realm.env \
//     --out deploy/keycloak/rendered/quranclass-realm.json
//
// Base: docker/keycloak/import/quranclass-realm.json (development realm, the
// single source of flows, roles, password policy, locales and themes).
// Overlay: deploy/keycloak/realm.production.json with ${VAR} / ${VAR:-default}.
// Clients merge by clientId, identity providers by alias, users are dropped
// except service accounts. The script refuses to write a realm that still
// contains development values (localhost, mailpit, dev secrets).
// Keycloak imports the file on first start only; later changes are made in
// the admin console or with partial import, never by re-importing.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const envFile = option('--env-file');
const outFile = resolve(root, option('--out', 'deploy/keycloak/rendered/quranclass-realm.json'));
const baseFile = resolve(root, option('--base', 'docker/keycloak/import/quranclass-realm.json'));
const overlayFile = resolve(root, option('--overlay', 'deploy/keycloak/realm.production.json'));

/** Minimal KEY=VALUE parser (no interpolation); quotes around values are removed. */
function readEnvFile(path) {
  const values = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match || line.trimStart().startsWith('#')) continue;
    let value = match[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    values[match[1]] = value;
  }
  return values;
}

const env = { ...process.env, ...(envFile ? readEnvFile(resolve(root, envFile)) : {}) };
const missing = new Set();

function substitute(value) {
  if (typeof value === 'string') {
    return value.replace(/\$\{([A-Z0-9_]+)(:-([^}]*))?\}/g, (_, name, hasDefault, fallback) => {
      const found = env[name];
      if (found !== undefined && found !== '') return found;
      if (hasDefault !== undefined) return fallback;
      missing.add(name);
      return '';
    });
  }
  if (Array.isArray(value)) return value.map(substitute);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substitute(item)]));
  }
  return value;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, overlay) {
  if (!isObject(base) || !isObject(overlay)) return overlay;
  const out = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    out[key] = key in base ? deepMerge(base[key], value) : value;
  }
  return out;
}

/** Merges overlay items into base items that share `key`; unknown overlay items are skipped. */
function mergeByKey(baseList = [], overlayList = [], key) {
  return baseList.map((item) => {
    const patch = overlayList.find((candidate) => candidate[key] === item[key]);
    return patch ? deepMerge(item, patch) : item;
  });
}

const base = JSON.parse(readFileSync(baseFile, 'utf8'));
const rawOverlay = JSON.parse(readFileSync(overlayFile, 'utf8'));
delete rawOverlay.$comment;
const { clients, identityProviders, ...overlay } = substitute(rawOverlay);

if (missing.size > 0) {
  console.error(`Missing values: ${[...missing].sort().join(', ')}`);
  console.error('Set them in the env file passed with --env-file (see deploy/env/keycloak-realm.env.example).');
  process.exit(1);
}

const realm = deepMerge(base, overlay);
realm.clients = mergeByKey(base.clients, clients, 'clientId');

// Identity providers: keep only those configured for this environment.
realm.identityProviders = mergeByKey(base.identityProviders, identityProviders, 'alias').filter(
  (provider) => {
    const configured = Boolean(provider.config?.clientId && provider.config?.clientSecret);
    if (!configured) {
      console.warn(`Identity provider "${provider.alias}" has no credentials: left out.`);
      realm.identityProviderMappers = (realm.identityProviderMappers ?? []).filter(
        (mapper) => mapper.identityProviderAlias !== provider.alias,
      );
    }
    return configured;
  },
);

// Development users never reach production; service accounts carry client roles.
realm.users = (base.users ?? []).filter((user) => user.username?.startsWith('service-account-'));

if (!realm.passwordPolicy) {
  console.warn('The base realm has no passwordPolicy: applying the production default.');
  realm.passwordPolicy =
    'length(10) and notUsername and notEmail and passwordHistory(3) and maxLength(128)';
}

const text = JSON.stringify(realm, null, 2);
const leftovers = text.match(/localhost|127\.0\.0\.1|mailpit|quranclass\.local|"dev-[a-z-]*secret"/g);
if (leftovers) {
  console.error(`Refusing to write: development values remain: ${[...new Set(leftovers)].join(', ')}`);
  process.exit(1);
}

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${text}\n`, { mode: 0o600 });
console.log(`Wrote ${outFile}`);
