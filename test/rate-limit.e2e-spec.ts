import { createTestApp, type TestApp } from './support/app.js';
import { expectProblem, signIn } from './support/seed.js';

const LIMIT = 10;

/**
 * The global limit (RATE_LIMIT_PER_MINUTE) counts per signed-in user, or per
 * client IP when signed out, so people behind one carrier IP (CGNAT) are not
 * throttled together. Counters live in process memory here (no REDIS_URL).
 */
describe('rate limiting', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { RATE_LIMIT_PER_MINUTE: String(LIMIT) } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('answers the 11th request in a minute from one user with a 429 problem', async () => {
    // signIn's own GET /me is the first request.
    const busy = await signIn(t, 'busy');
    for (let i = 2; i <= LIMIT; i++) {
      await t.http.get('/api/v1/me').set('authorization', busy.auth).expect(200);
    }

    const limited = await t.http.get('/api/v1/me').set('authorization', busy.auth);
    const body = expectProblem(limited, 429, 'too-many-requests');
    expect(body['detail']).not.toMatch(/throttl/i);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);

    // Another user on the same IP has their own allowance.
    const neighbour = await signIn(t, 'neighbour');
    await t.http.get('/api/v1/me').set('authorization', neighbour.auth).expect(200);

    // Health probes are never throttled.
    await t.http.get('/health/live').expect(200);
  });

  it('limits anonymous callers per client IP, read from the trusted proxy header', async () => {
    const visitor = '203.0.113.7';
    for (let i = 1; i <= LIMIT; i++) {
      await t.http.get('/api/v1/packages').set('x-forwarded-for', visitor).expect(200);
    }
    const limited = await t.http.get('/api/v1/packages').set('x-forwarded-for', visitor);
    expectProblem(limited, 429, 'too-many-requests');

    await t.http.get('/api/v1/packages').set('x-forwarded-for', '203.0.113.8').expect(200);
  });
});
