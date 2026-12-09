import { randomUUID } from 'node:crypto';
import { createTestApp, type TestApp } from './support/app.js';
import {
  expectProblem,
  karachiTime,
  seedAdultStudent,
  seedApprovedUstad,
  USTAD_HOURLY_RATE_MINOR,
} from './support/seed.js';

type Ustad = Awaited<ReturnType<typeof seedApprovedUstad>>;
type Student = Awaited<ReturnType<typeof seedAdultStudent>>;

interface RequestView {
  id: string;
  status: string;
  type: string;
  sessionStarts: string[];
  teacher: { id: string };
  student: { id: string };
  price: { currency: string; subtotalMinor: number; discountMinor: number; totalMinor: number };
  bookingId: string | null;
}

/**
 * The core marketplace flow (PRD §7–8): a learner finds an approved Ustad,
 * requests a single class inside their availability, and the Ustad accepts,
 * which creates the booking, its held class and the invoice in one step.
 * POST /bookings is also the @Idempotent route under test.
 */
describe('booking request: learner requests, Ustad accepts', () => {
  let t: TestApp;
  let ustad: Ustad;
  let student: Student;
  let packageId: string;
  let body: Record<string, unknown>;
  let request: RequestView;
  const idempotencyKey = randomUUID();
  // Three days ahead at 10:00 Pakistan time: past the 12 h lead time, inside availability.
  const classStart = karachiTime(3, 10);

  beforeAll(async () => {
    t = await createTestApp();
    ustad = await seedApprovedUstad(t);
    student = await seedAdultStudent(t);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lists the approved Ustad in the public marketplace', async () => {
    const response = await t.http
      .get('/api/v1/teachers')
      .query({ specialization: 'TAJWEED' })
      .expect(200);
    const items = (response.body as { items: { id: string; displayName: string }[] }).items;
    expect(items).toEqual([expect.objectContaining({ id: ustad.teacherId })]);

    // A program the Ustad does not teach does not match.
    const hifz = await t.http.get('/api/v1/teachers').query({ specialization: 'HIFZ' }).expect(200);
    expect((hifz.body as { items: unknown[] }).items).toEqual([]);
  });

  it('lets the Ustad publish weekly availability', async () => {
    const windows = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
      weekday,
      startMinute: 6 * 60,
      endMinute: 22 * 60,
    }));
    const response = await t.http
      .put('/api/v1/me/availability')
      .set('authorization', ustad.auth)
      .send({ timezone: 'Asia/Karachi', windows })
      .expect(200);
    expect(response.body).toMatchObject({ timezone: 'Asia/Karachi' });
    expect((response.body as { windows: unknown[] }).windows).toHaveLength(7);
  });

  it('quotes a 30-minute single class at half the hourly rate', async () => {
    const packages = await t.http.get('/api/v1/packages').expect(200);
    const single = (packages.body as { id: string; key: string }[]).find(
      (pkg) => pkg.key === 'single-30',
    );
    expect(single).toBeDefined();
    packageId = single!.id;

    const quote = await t.http
      .get('/api/v1/bookings/quote')
      .set('authorization', student.auth)
      .query({ teacherId: ustad.teacherId, packageId })
      .expect(200);
    expect(quote.body).toMatchObject({
      durationMinutes: 30,
      sessionCount: 1,
      currency: 'PKR',
      subtotalMinor: USTAD_HOURLY_RATE_MINOR / 2,
      totalMinor: USTAD_HOURLY_RATE_MINOR / 2,
    });
  });

  it('refuses a class time outside the Ustad’s availability', async () => {
    const response = await t.http
      .post('/api/v1/bookings')
      .set('authorization', student.auth)
      .set('idempotency-key', randomUUID())
      .send({
        teacherId: ustad.teacherId,
        packageId,
        specialization: 'TAJWEED',
        timezone: 'Asia/Karachi',
        sessionStarts: [karachiTime(3, 23)],
      });
    expectProblem(response, 409, 'outside-availability');
  });

  it('creates a pending request with a price snapshot', async () => {
    body = {
      teacherId: ustad.teacherId,
      packageId,
      specialization: 'TAJWEED',
      level: 'BEGINNER',
      timezone: 'Asia/Karachi',
      sessionStarts: [classStart],
      message: 'Tajweed of Surah Al-Mulk, please.',
    };
    const response = await t.http
      .post('/api/v1/bookings')
      .set('authorization', student.auth)
      .set('idempotency-key', idempotencyKey)
      .send(body);
    expect(response.status).toBe(201);
    request = response.body as RequestView;
    expect(request).toMatchObject({
      status: 'PENDING',
      type: 'HOURLY',
      sessionStarts: [classStart],
      teacher: { id: ustad.teacherId },
      student: { id: student.studentId },
      price: { currency: 'PKR', subtotalMinor: 100_000, discountMinor: 0, totalMinor: 100_000 },
      bookingId: null,
    });
    expect(response.headers['idempotent-replay']).toBeUndefined();
  });

  describe('idempotency (Idempotency-Key on POST /bookings)', () => {
    it('replays the stored response for a retry with the same key and body', async () => {
      const retry = await t.http
        .post('/api/v1/bookings')
        .set('authorization', student.auth)
        .set('idempotency-key', idempotencyKey)
        .send(body);
      expect(retry.status).toBe(201);
      expect(retry.headers['idempotent-replay']).toBe('true');
      expect(retry.body).toEqual(request);
      expect(await t.prisma.bookingRequest.count({ where: { studentId: student.studentId } })).toBe(
        1,
      );
    });

    it('refuses the same key with a different body', async () => {
      const response = await t.http
        .post('/api/v1/bookings')
        .set('authorization', student.auth)
        .set('idempotency-key', idempotencyKey)
        .send({ ...body, message: 'Something else entirely.' });
      expectProblem(response, 400, 'idempotency-key-reused');
    });

    it('requires a well-formed key', async () => {
      const missing = await t.http
        .post('/api/v1/bookings')
        .set('authorization', student.auth)
        .send(body);
      expectProblem(missing, 400, 'idempotency-key-required');

      const malformed = await t.http
        .post('/api/v1/bookings')
        .set('authorization', student.auth)
        .set('idempotency-key', 'short')
        .send(body);
      expectProblem(malformed, 400, 'idempotency-key-required');
    });

    it('still refuses a true duplicate sent with a new key', async () => {
      const response = await t.http
        .post('/api/v1/bookings')
        .set('authorization', student.auth)
        .set('idempotency-key', randomUUID())
        .send(body);
      expectProblem(response, 409, 'request-already-pending');
    });
  });

  it('shows the request to the Ustad, and only the Ustad may accept it', async () => {
    const incoming = await t.http
      .get('/api/v1/bookings/requests/incoming')
      .set('authorization', ustad.auth)
      .expect(200);
    expect((incoming.body as { items: { id: string }[] }).items.map((r) => r.id)).toEqual([
      request.id,
    ]);

    const byStudent = await t.http
      .post(`/api/v1/bookings/requests/${request.id}/accept`)
      .set('authorization', student.auth)
      .send({});
    expectProblem(byStudent, 403, 'role-required');
  });

  it('accepts: booking, held class and invoice are created together', async () => {
    const response = await t.http
      .post(`/api/v1/bookings/requests/${request.id}/accept`)
      .set('authorization', ustad.auth)
      .send({});
    expect(response.status).toBe(200);
    const accepted = response.body as RequestView;
    expect(accepted).toMatchObject({ id: request.id, status: 'ACCEPTED' });
    expect(accepted.bookingId).toEqual(expect.any(String));

    const booking = await t.http
      .get(`/api/v1/bookings/${accepted.bookingId}`)
      .set('authorization', student.auth)
      .expect(200);
    expect(booking.body).toMatchObject({ id: accepted.bookingId });

    const sessions = await t.prisma.classSession.findMany({
      where: { bookingId: accepted.bookingId! },
    });
    expect(sessions.map((s) => s.startsAt.toISOString())).toEqual([classStart]);
    expect(sessions[0]?.teacherId).toBe(ustad.teacherId);

    const invoices = await t.prisma.invoice.findMany({
      where: { bookingId: accepted.bookingId! },
    });
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ totalMinor: 100_000, payerId: student.userId });

    // Accepting twice is refused; the request is no longer pending.
    const again = await t.http
      .post(`/api/v1/bookings/requests/${request.id}/accept`)
      .set('authorization', ustad.auth)
      .send({});
    expect(again.status).toBe(409);
  });

  it('holds the accepted time: another learner cannot request it', async () => {
    const other = await seedAdultStudent(t, 'second-student');
    const response = await t.http
      .post('/api/v1/bookings')
      .set('authorization', other.auth)
      .set('idempotency-key', randomUUID())
      .send({ ...body, message: undefined });
    expectProblem(response, 409, 'slot-unavailable');
  });
});
