// Applies the realm hardening and localisation from
// docker/keycloak/import/quranclass-realm.json to a Keycloak that is already
// running. The realm import only runs when the realm does not exist yet, so a
// dev database created earlier never picked these settings up.
//
// What it sets: Urdu + English locales, the quranclass login/email theme,
// password policy, brute-force and token lifespans, login error events, the
// view-events role for the API's service account and, when GOOGLE_CLIENT_ID
// and GOOGLE_CLIENT_SECRET are set, the Google identity provider.
//
// Usage (from the repo root):
//   node scripts/dev/kc-apply-hardening.mjs
//   GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... node scripts/dev/kc-apply-hardening.mjs
// Optional: KC_URL (http://localhost:8180), KC_REALM (quranclass),
// KC_ADMIN_USER / KC_ADMIN_PASSWORD (admin / admin, the compose bootstrap admin).
// The theme files must be in the container: compose mounts them; for a
// container started before the mount existed, copy them in:
//   docker cp docker/keycloak/themes/quranclass quranclass-keycloak-1:/opt/keycloak/themes/
import { readFile } from 'node:fs/promises';

const baseUrl = (process.env.KC_URL ?? 'http://localhost:8180').replace(/\/+$/, '');
const realm = process.env.KC_REALM ?? 'quranclass';
const adminUser = process.env.KC_ADMIN_USER ?? 'admin';
const adminPassword = process.env.KC_ADMIN_PASSWORD ?? 'admin';
const serviceClientId = 'quranclass-backend';

/** Realm fields copied from the import file. */
const REALM_KEYS = [
  'internationalizationEnabled',
  'supportedLocales',
  'defaultLocale',
  'loginTheme',
  'emailTheme',
  'passwordPolicy',
  'revokeRefreshToken',
  'bruteForceProtected',
  'permanentLockout',
  'failureFactor',
  'waitIncrementSeconds',
  'maxFailureWaitSeconds',
  'minimumQuickLoginWaitSeconds',
  'quickLoginCheckMilliSeconds',
  'maxDeltaTimeSeconds',
  'accessTokenLifespan',
  'accessCodeLifespan',
  'actionTokenGeneratedByUserLifespan',
  'actionTokenGeneratedByAdminLifespan',
  'ssoSessionIdleTimeout',
  'ssoSessionMaxLifespan',
];
const EVENT_KEYS = [
  'eventsEnabled',
  'eventsExpiration',
  'enabledEventTypes',
  'adminEventsEnabled',
  'adminEventsDetailsEnabled',
];

const source = JSON.parse(
  await readFile(new URL('../../docker/keycloak/import/quranclass-realm.json', import.meta.url)),
);
const pick = (keys) =>
  Object.fromEntries(keys.filter((k) => k in source).map((k) => [k, source[k]]));

const token = await adminToken();
const api = (path, init = {}) =>
  fetch(`${baseUrl}/admin/realms/${realm}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...init.headers,
    },
  });
const json = async (path) => {
  const res = await api(path);
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
};
const send = async (method, path, body) => {
  const res = await api(path, { method, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${await res.text()}`);
  return res;
};

// 1. Realm settings. A partial representation only changes the fields it carries.
await send('PUT', '', pick(REALM_KEYS));
console.log('realm: locales, themes, password policy, brute force and token lifespans applied');

// 2. Events. This endpoint replaces the whole config, so keep the current listeners.
const events = await json('/events/config');
await send('PUT', '/events/config', { ...events, ...pick(EVENT_KEYS) });
console.log('events: login error events stored for', source.eventsExpiration, 'seconds');

// 3. The API reads login failures (security events), which needs view-events.
const [backend] = await json(`/clients?clientId=${serviceClientId}`);
const [realmManagement] = await json('/clients?clientId=realm-management');
if (backend && realmManagement) {
  const serviceUser = await json(`/clients/${backend.id}/service-account-user`);
  const role = await json(`/clients/${realmManagement.id}/roles/view-events`);
  await send('POST', `/users/${serviceUser.id}/role-mappings/clients/${realmManagement.id}`, [
    role,
  ]);
  console.log(`service account: ${serviceClientId} has realm-management/view-events`);
} else {
  console.warn(`service account: client ${serviceClientId} not found, skipped view-events`);
}

// 4. Google sign-in (PRD §5 STU-01), only when credentials are given.
const googleId = process.env.GOOGLE_CLIENT_ID;
const googleSecret = process.env.GOOGLE_CLIENT_SECRET;
if (googleId && googleSecret) {
  await applyGoogle(googleId, googleSecret);
} else {
  console.log('google: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set, skipped');
}

// 5. Show the result.
const after = await json('');
console.log(
  'check:',
  JSON.stringify({
    supportedLocales: after.supportedLocales,
    loginTheme: after.loginTheme,
    emailTheme: after.emailTheme,
    passwordPolicy: after.passwordPolicy,
  }),
);

async function adminToken() {
  const res = await fetch(`${baseUrl}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: adminUser,
      password: adminPassword,
    }),
  });
  if (!res.ok) throw new Error(`admin login failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

async function applyGoogle(clientId, clientSecret) {
  const alias = 'google';
  const provider = {
    alias,
    providerId: 'google',
    displayName: 'Google',
    enabled: true,
    // Google only returns verified addresses; the API refuses email_verified=false.
    trustEmail: true,
    storeToken: false,
    linkOnly: false,
    firstBrokerLoginFlowAlias: 'first broker login',
    config: {
      clientId,
      clientSecret,
      defaultScope: 'openid profile email',
      syncMode: 'IMPORT',
    },
  };
  const existing = await api(`/identity-provider/instances/${alias}`);
  if (existing.ok) {
    await send('PUT', `/identity-provider/instances/${alias}`, provider);
  } else {
    await send('POST', '/identity-provider/instances', provider);
  }

  // Name and email come from Google's profile on first login only (IMPORT), so
  // a user who edits their name in Quran Class keeps the edit.
  const wanted = [
    { name: 'email', jsonField: 'email', userAttribute: 'email' },
    { name: 'first-name', jsonField: 'given_name', userAttribute: 'firstName' },
    { name: 'last-name', jsonField: 'family_name', userAttribute: 'lastName' },
  ];
  const mappers = await json(`/identity-provider/instances/${alias}/mappers`);
  for (const m of wanted) {
    const body = {
      name: m.name,
      identityProviderAlias: alias,
      identityProviderMapper: 'google-user-attribute-mapper',
      config: { syncMode: 'IMPORT', jsonField: m.jsonField, userAttribute: m.userAttribute },
    };
    const current = mappers.find((x) => x.name === m.name);
    if (current) {
      await send('PUT', `/identity-provider/instances/${alias}/mappers/${current.id}`, {
        ...body,
        id: current.id,
      });
    } else {
      await send('POST', `/identity-provider/instances/${alias}/mappers`, body);
    }
  }
  console.log(
    `google: identity provider ready. Authorised redirect URI for the Google OAuth client: ${baseUrl}/realms/${realm}/broker/${alias}/endpoint`,
  );
}
