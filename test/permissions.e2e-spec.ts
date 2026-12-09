import { createTestApp, type TestApp } from './support/app.js';
import { expectProblem, type Persona, signIn } from './support/seed.js';

/**
 * Staff access comes from roles and permissions stored in the database
 * (ARCHITECTURE §2.2), checked by @RequirePermissions on each route. These
 * use the seeded system roles: finance_manager (payments.verify,
 * coupons.manage, ...) and support_agent (bookings.manage, students.read, ...).
 */
describe('staff permissions', () => {
  let t: TestApp;
  let finance: Persona;
  let support: Persona;
  let superAdmin: Persona;

  beforeAll(async () => {
    t = await createTestApp();
    finance = await signIn(t, 'finance', ['finance_manager']);
    support = await signIn(t, 'support', ['support_agent']);
    superAdmin = await signIn(t, 'superadmin', ['super_admin']);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lists exactly the permissions of the role in GET /me', async () => {
    const me = await t.http.get('/api/v1/me').set('authorization', finance.auth).expect(200);
    expect(me.body).toMatchObject({
      roles: ['finance_manager'],
      permissions: expect.arrayContaining(['payments.verify', 'coupons.manage']),
      onboarded: true,
    });
    expect((me.body as { permissions: string[] }).permissions).not.toContain('bookings.manage');
  });

  it('GET /admin/payments: payments.verify passes, support is refused', async () => {
    const allowed = await t.http.get('/api/v1/admin/payments').set('authorization', finance.auth);
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ items: [], nextCursor: null });

    const refused = await t.http.get('/api/v1/admin/payments').set('authorization', support.auth);
    const body = expectProblem(refused, 403, 'permission-required');
    expect(body['details']).toEqual({ missing: ['payments.verify'] });
  });

  it('GET /admin/bookings: bookings.manage passes, finance is refused', async () => {
    await t.http.get('/api/v1/admin/bookings').set('authorization', support.auth).expect(200);

    const refused = await t.http.get('/api/v1/admin/bookings').set('authorization', finance.auth);
    const body = expectProblem(refused, 403, 'permission-required');
    expect(body['details']).toEqual({ missing: ['bookings.manage'] });
  });

  it('POST /admin/coupons: coupons.manage creates, support cannot, and only the allowed write is audited', async () => {
    const coupon = { kind: 'PERCENT', percentBasisPoints: 1000, perUserLimit: 1 };

    const refused = await t.http
      .post('/api/v1/admin/coupons')
      .set('authorization', support.auth)
      .send({ ...coupon, code: 'SUPPORT10' });
    expectProblem(refused, 403, 'permission-required');
    expect(await t.prisma.coupon.count({ where: { code: 'SUPPORT10' } })).toBe(0);

    const created = await t.http
      .post('/api/v1/admin/coupons')
      .set('authorization', finance.auth)
      .send({ ...coupon, code: 'RAMADAN10' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ code: 'RAMADAN10', kind: 'PERCENT', active: true });

    // audit.read is super-admin only among the system roles.
    const auditAsFinance = await t.http
      .get('/api/v1/admin/audit-logs')
      .set('authorization', finance.auth)
      .query({ actorId: finance.userId });
    expectProblem(auditAsFinance, 403, 'permission-required');

    const audit = await t.http
      .get('/api/v1/admin/audit-logs')
      .set('authorization', superAdmin.auth)
      .query({ actorId: finance.userId, action: 'coupon.' })
      .expect(200);
    expect((audit.body as { items: { action: string }[] }).items.map((i) => i.action)).toEqual([
      'coupon.created',
    ]);
  });

  it('applies a change to a role’s permissions on the next request, without a new token', async () => {
    const role = await t.prisma.role.findUniqueOrThrow({ where: { key: 'finance_manager' } });
    await t.prisma.rolePermission.delete({
      where: { roleId_permissionKey: { roleId: role.id, permissionKey: 'payments.verify' } },
    });

    const refused = await t.http.get('/api/v1/admin/payments').set('authorization', finance.auth);
    expectProblem(refused, 403, 'permission-required');
    // Other permissions of the role still work.
    await t.http.get('/api/v1/admin/coupons').set('authorization', finance.auth).expect(200);
  });
});
