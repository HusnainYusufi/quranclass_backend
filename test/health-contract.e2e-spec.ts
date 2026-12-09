import { createTestApp, type TestApp } from './support/app.js';
import { expectProblem, signIn } from './support/seed.js';

describe('health and error contract', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('answers the liveness probe without a token, outside the versioned prefix', async () => {
    const response = await t.http.get('/health/live').expect(200);
    expect(response.body).toMatchObject({ status: 'ok' });
    // Every response carries a request ID for log correlation.
    expect(response.headers['x-request-id']).toMatch(/^[\w.-]+$/);
  });

  it('reports readiness from a real database ping', async () => {
    const response = await t.http.get('/health/ready').expect(200);
    expect(response.body).toMatchObject({ status: 'ok', info: { database: { status: 'up' } } });
  });

  it('answers an unknown route with an RFC 9457 problem, not an HTML page', async () => {
    const response = await t.http.get('/api/v1/no-such-route');
    const body = expectProblem(response, 404);
    expect(body).toMatchObject({ title: 'Not Found', instance: '/api/v1/no-such-route' });
    expect(JSON.stringify(body)).not.toMatch(/stack|at \w+ \(/);
  });

  it('turns an invalid query into a validation-failed problem naming each bad field', async () => {
    const response = await t.http.get('/api/v1/teachers').query({ minRating: 7, colour: 'green' });
    const body = expectProblem(response, 400, 'validation-failed');
    const issues = body['errors'] as { path: string; message: string }[];
    expect(issues).toEqual(
      expect.arrayContaining([
        { path: 'minRating', message: expect.any(String) },
        // Unknown parameters are refused (strict schema), each under its own name.
        { path: 'colour', message: expect.stringContaining('colour') },
      ]),
    );
  });

  it('validates request bodies on authenticated routes the same way', async () => {
    const student = await signIn(t, 'contract');
    const response = await t.http
      .patch('/api/v1/me')
      .set('authorization', student.auth)
      .send({ timezone: 'Mars/Olympus_Mons' });
    const body = expectProblem(response, 400, 'validation-failed');
    expect(body['errors']).toEqual([expect.objectContaining({ path: 'timezone' })]);
  });
});
