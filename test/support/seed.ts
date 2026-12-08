import { randomUUID } from 'node:crypto';
import type { Role } from '../../src/common/auth/role.js';
import type { TestApp } from './app.js';

/** A signed-in person: their local user and a valid access token. */
export interface Persona {
  readonly userId: string;
  readonly keycloakId: string;
  readonly email: string;
  readonly token: string;
  /** `Authorization` header value. */
  readonly auth: string;
}

/**
 * Signs a new person in the way a real first login does: a Keycloak token
 * for an unknown subject, then GET /me, which provisions the local user.
 * Roles are then granted in the database, where the API reads them from.
 */
export async function signIn(
  t: TestApp,
  label: string,
  roles: readonly Role[] = [],
): Promise<Persona> {
  const keycloakId = randomUUID();
  const email = `${label}-${keycloakId.slice(0, 8)}@e2e.quranclass.test`;
  const token = await t.tokens.mint({ sub: keycloakId, email, name: `E2E ${label}` });
  const me = await t.http.get('/api/v1/me').set('authorization', `Bearer ${token}`).expect(200);
  const userId = (me.body as { id: string }).id;
  await grantRoles(t, userId, roles);
  return { userId, keycloakId, email, token, auth: `Bearer ${token}` };
}

export async function grantRoles(t: TestApp, userId: string, roles: readonly Role[]) {
  for (const key of roles) {
    const role = await t.prisma.role.findUniqueOrThrow({ where: { key } });
    await t.prisma.userRole.create({ data: { userId, roleId: role.id } });
  }
}

/** Rates in minor units (paisa): Rs 2,000 an hour, Rs 16,000 a month. */
export const USTAD_HOURLY_RATE_MINOR = 200_000;
export const USTAD_MONTHLY_RATE_MINOR = 1_600_000;

/**
 * An Ustad as they stand after approval and agreement acceptance: an ACTIVE,
 * published profile with rates and the `ustad` role (PRD §6). Availability
 * is left to the test, which sets it through the API.
 */
export async function seedApprovedUstad(t: TestApp, label = 'ustad') {
  const persona = await signIn(t, label, ['ustad']);
  const now = new Date();
  const profile = await t.prisma.teacherProfile.create({
    data: {
      userId: persona.userId,
      status: 'ACTIVE',
      displayName: `Ustad E2E ${persona.keycloakId.slice(0, 4)}`,
      gender: 'MALE',
      headline: 'Tajweed and Nazra for adults',
      yearsExperience: 8,
      languages: ['ur', 'en'],
      specializations: ['TAJWEED', 'NAZRA'],
      credentials: [],
      ageGroups: ['ADULTS'],
      timezone: 'Asia/Karachi',
      rank: 'CERTIFIED',
      hourlyRateMinor: USTAD_HOURLY_RATE_MINOR,
      monthlyRateMinor: USTAD_MONTHLY_RATE_MINOR,
      approvedAt: now,
      agreementAcceptedAt: now,
      publishedAt: now,
    },
  });
  return { ...persona, teacherId: profile.id, displayName: profile.displayName };
}

/**
 * An adult learner as onboarding leaves them: a student profile, a verified
 * phone (needed to book, PRD §28 AC-01) and the `student` role.
 */
export async function seedAdultStudent(t: TestApp, label = 'student') {
  const persona = await signIn(t, label, ['student']);
  await t.prisma.user.update({
    where: { id: persona.userId },
    data: {
      accountType: 'STUDENT',
      onboardedAt: new Date(),
      dateOfBirth: new Date('1994-03-15'),
      gender: 'MALE',
      country: 'PK',
      timezone: 'Asia/Karachi',
      phone: `+92300${String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0')}`,
      phoneVerifiedAt: new Date(),
    },
  });
  const profile = await t.prisma.studentProfile.create({
    data: { userId: persona.userId, learningObjective: 'TAJWEED', currentLevel: 'BEGINNER' },
  });
  return { ...persona, studentId: profile.id };
}

/** An ISO instant for a Pakistan wall-clock time `daysAhead` days from now. */
export function karachiTime(daysAhead: number, hour: number, minute = 0): string {
  const day = new Date(Date.now() + daysAhead * 86_400_000 + 5 * 3_600_000)
    .toISOString()
    .slice(0, 10);
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return new Date(`${day}T${hh}:${mm}:00+05:00`).toISOString();
}

/** Asserts an RFC 9457 problem response and returns its body. */
export function expectProblem(
  response: { status: number; headers: Record<string, string>; body: unknown },
  status: number,
  code?: string,
): Record<string, unknown> {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  const body = response.body as Record<string, unknown>;
  expect(body).toMatchObject({ status, title: expect.any(String), type: expect.any(String) });
  if (code !== undefined) {
    expect(body['code']).toBe(code);
    expect(body['type']).toBe(`urn:quranclass:problem:${code}`);
  }
  return body;
}
