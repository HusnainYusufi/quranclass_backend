import { randomUUID } from 'node:crypto';
import { createTestApp, type TestApp } from './support/app.js';
import { ISSUER } from './support/env.js';
import type { TokenClaims } from './support/tokens.js';
import { expectProblem, signIn } from './support/seed.js';

describe('authentication', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  const someone = (): TokenClaims => {
    const sub = randomUUID();
    return { sub, email: `probe-${sub.slice(0, 8)}@e2e.quranclass.test` };
  };

  it('refuses a request without a token and says how to authenticate', async () => {
    const response = await t.http.get('/api/v1/me');
    expectProblem(response, 401);
    expect(response.headers['www-authenticate']).toBe('Bearer realm="quranclass"');
  });

  it('refuses a non-bearer Authorization header', async () => {
    const response = await t.http.get('/api/v1/me').set('authorization', 'Basic dXNlcjpwYXNz');
    expectProblem(response, 401);
  });

  // Each rejected token must be refused before the API looks the subject up:
  // no local user may be provisioned from it.
  const rejected: [string, (claims: TokenClaims) => Promise<string>][] = [
    ['an expired token', (claims) => t.tokens.mint({ ...claims, expiresIn: -120 })],
    [
      'a token for another audience',
      (claims) => t.tokens.mint({ ...claims, extra: { aud: 'account' } }),
    ],
    [
      'a token from another realm',
      (claims) => t.tokens.mint({ ...claims, extra: { iss: `${ISSUER}-staging` } }),
    ],
    ['a token signed by an untrusted key', (claims) => t.tokens.mintWithForeignKey(claims)],
    [
      'a refresh token instead of an access token',
      (claims) => t.tokens.mint({ ...claims, extra: { typ: 'Refresh' } }),
    ],
    ['a malformed token', () => Promise.resolve('not.a.jwt')],
  ];

  it.each(rejected)('refuses %s with 401 invalid_token', async (_label, makeToken) => {
    const claims = someone();
    const response = await t.http
      .get('/api/v1/me')
      .set('authorization', `Bearer ${await makeToken(claims)}`);
    expectProblem(response, 401);
    expect(response.headers['www-authenticate']).toBe(
      'Bearer realm="quranclass", error="invalid_token"',
    );
    expect(await t.prisma.user.count({ where: { keycloakId: claims.sub } })).toBe(0);
  });

  it('provisions the user on first login and returns the same user afterwards', async () => {
    const claims = { ...someone(), name: 'Amina Siddiqui' };
    const token = await t.tokens.mint(claims);

    const first = await t.http.get('/api/v1/me').set('authorization', `Bearer ${token}`);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      email: claims.email,
      fullName: 'Amina Siddiqui',
      roles: [],
      permissions: [],
      onboarded: false,
    });

    const second = await t.http.get('/api/v1/me').set('authorization', `Bearer ${token}`);
    expect(second.status).toBe(200);
    expect((second.body as { id: string }).id).toBe((first.body as { id: string }).id);
    expect(await t.prisma.user.count({ where: { keycloakId: claims.sub } })).toBe(1);
  });

  it('refuses a valid token whose email is not verified', async () => {
    const token = await t.tokens.mint({ ...someone(), emailVerified: false });
    const response = await t.http.get('/api/v1/me').set('authorization', `Bearer ${token}`);
    expectProblem(response, 403, 'email-not-verified');
  });

  it('refuses a disabled account even with a valid token', async () => {
    const person = await signIn(t, 'suspended', ['student']);
    await t.prisma.user.update({ where: { id: person.userId }, data: { status: 'SUSPENDED' } });
    const response = await t.http.get('/api/v1/me').set('authorization', person.auth);
    expectProblem(response, 403, 'account-disabled');
  });

  it('refuses a student on a staff endpoint and records the refusal', async () => {
    const student = await signIn(t, 'student', ['student']);
    const response = await t.http.get('/api/v1/admin/payments').set('authorization', student.auth);
    const body = expectProblem(response, 403, 'permission-required');
    expect(body['details']).toEqual({ missing: ['payments.verify'] });

    // Repeated refusals feed the security alert rules (PRD §28).
    const events = await t.prisma.securityEvent.findMany({
      where: { userId: student.userId, type: 'access.denied' },
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.metadata).toMatchObject({
      code: 'permission-required',
      method: 'GET',
      route: '/api/v1/admin/payments',
    });
  });
});
