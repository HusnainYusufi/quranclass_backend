import { describe, expect, it } from 'vitest';
import { audiencesFor, isShowing, windowProblem } from './audience.js';

describe('audiencesFor', () => {
  it('shows everyone-notices to any user', () => {
    expect(audiencesFor(new Set())).toEqual(['EVERYONE']);
    expect(audiencesFor(new Set(['super_admin']))).toEqual(['EVERYONE']);
  });

  it('adds the audience for each customer role held', () => {
    expect(audiencesFor(new Set(['student', 'parent']))).toEqual([
      'EVERYONE',
      'LEARNERS',
      'PARENTS',
    ]);
    expect(audiencesFor(new Set(['ustad']))).toEqual(['EVERYONE', 'USTADS']);
  });
});

describe('isShowing', () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const base = { status: 'PUBLISHED', publishedAt: new Date('2026-12-01T00:00:00Z') };

  it('shows a published notice with no window', () => {
    expect(isShowing({ ...base, startsAt: null, endsAt: null }, now)).toBe(true);
  });

  it('hides drafts and archived notices', () => {
    expect(isShowing({ ...base, status: 'DRAFT', startsAt: null, endsAt: null }, now)).toBe(false);
    expect(isShowing({ ...base, status: 'ARCHIVED', startsAt: null, endsAt: null }, now)).toBe(
      false,
    );
  });

  it('respects the start and end of the window', () => {
    const later = new Date('2026-12-09T00:00:00Z');
    const earlier = new Date('2026-12-08T09:00:00Z');
    expect(isShowing({ ...base, startsAt: later, endsAt: null }, now)).toBe(false);
    expect(isShowing({ ...base, startsAt: null, endsAt: earlier }, now)).toBe(false);
    expect(isShowing({ ...base, startsAt: earlier, endsAt: later }, now)).toBe(true);
  });
});

describe('windowProblem', () => {
  it('rejects an end at or before the start', () => {
    const at = new Date('2026-12-08T10:00:00Z');
    expect(windowProblem({ startsAt: at, endsAt: at })).not.toBeNull();
    expect(windowProblem({ startsAt: at, endsAt: null })).toBeNull();
    expect(windowProblem({ startsAt: null, endsAt: at })).toBeNull();
  });
});
