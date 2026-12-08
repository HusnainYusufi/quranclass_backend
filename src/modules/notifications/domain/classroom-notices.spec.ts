import { describe, expect, it } from 'vitest';
import { PortalLinks } from './links.js';
import { interpolate } from './render.js';
import { TEMPLATES } from './templates.js';

const en = { locale: 'en' as const, timeZone: 'Asia/Karachi' };
const ur = { locale: 'ur' as const, timeZone: 'Asia/Karachi' };

describe('classroom notices', () => {
  it('tells staff why a class needs them, in both languages', () => {
    const body = TEMPLATES['session.missed.staff'].en.body;
    expect(interpolate(body, { status: 'USTAD_NO_SHOW' }, en)).toContain('replacement');
    expect(interpolate(body, { status: 'UNDER_REVIEW' }, en)).toContain('ended early');
    expect(
      interpolate(TEMPLATES['session.missed.staff'].ur.body, { status: 'BOTH_ABSENT' }, ur),
    ).not.toContain('{');
  });

  it('names the disputed outcome', () => {
    const body = TEMPLATES['session.disputed.party'].en.body;
    expect(interpolate(body, { previousStatus: 'USTAD_NO_SHOW' }, en)).toContain(
      'Ustad did not join',
    );
  });

  it('sends late nudges as urgent and links staff to the class', () => {
    expect(TEMPLATES['session.late.learner'].channels).toEqual(
      TEMPLATES['session.late.ustad'].channels,
    );
    expect(
      interpolate(
        TEMPLATES['session.late.learner'].en.body,
        { teacherName: 'Ustad Bilal', minutesLate: 4 },
        en,
      ),
    ).toContain('4 minutes ago');
    expect(PortalLinks.adminClassSession('abc')).toBe('/admin/monitoring/sessions/abc');
  });
});
