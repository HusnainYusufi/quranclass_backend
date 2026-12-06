// Dev-only: obtains a real access token through the portal client's
// authorization-code + PKCE flow by submitting Keycloak's login form.
// Usage: node kc-login.mjs <username> <password>   -> prints the access token
import { createHash, randomBytes } from 'node:crypto';

const [username, password] = process.argv.slice(2);
const issuer = 'http://localhost:8180/realms/quranclass';
const clientId = 'quranclass-portal';
const clientSecret = 'dev-portal-secret';
const redirectUri = 'http://localhost:3300/api/auth/callback/keycloak';

const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const cookies = new Map();
const keep = (res) => {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const [k, ...v] = pair.split('=');
    cookies.set(k, v.join('='));
  }
};
const cookieHeader = () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');

const authUrl = new URL(`${issuer}/protocol/openid-connect/auth`);
authUrl.search = new URLSearchParams({
  client_id: clientId,
  response_type: 'code',
  scope: 'openid profile email',
  redirect_uri: redirectUri,
  code_challenge: challenge,
  code_challenge_method: 'S256',
  state: 'dev',
}).toString();

const page = await fetch(authUrl, { redirect: 'manual' });
keep(page);
const html = await page.text();
const action = html.match(/id="kc-form-login"[^>]*action="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
if (!action) throw new Error('login form not found');

const login = await fetch(action, {
  method: 'POST',
  redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: cookieHeader() },
  body: new URLSearchParams({ username, password, credentialId: '' }),
});
const location = login.headers.get('location');
const code = location && new URL(location).searchParams.get('code');
if (!code) throw new Error(`login failed: HTTP ${login.status}`);

const tokenRes = await fetch(`${issuer}/protocol/openid-connect/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
    code_verifier: verifier,
  }),
});
const tokens = await tokenRes.json();
if (!tokens.access_token) throw new Error(JSON.stringify(tokens));
process.stdout.write(tokens.access_token);
