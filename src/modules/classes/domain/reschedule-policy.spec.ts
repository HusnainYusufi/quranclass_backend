import { describe, expect, it } from 'vitest';
import { proposalProblem, rescheduleMode } from './reschedule-policy.js';

const now = new Date('2026-12-07T10:00:00Z');
const hours = (h: number) => new Date(now.getTime() + h * 3_600_000);

describe('reschedule policy', () => {
  it('moves scheduled sessions and replaces missed ones', () => {
    expect(rescheduleMode('SCHEDULED')).toBe('move');
    expect(rescheduleMode('USTAD_NO_SHOW')).toBe('replacement');
    expect(rescheduleMode('INTERRUPTED')).toBe('replacement');
    expect(rescheduleMode('STUDENT_NO_SHOW')).toBeNull();
    expect(rescheduleMode('TENTATIVE')).toBeNull();
    expect(rescheduleMode('COMPLETED')).toBeNull();
  });

  const base = { now, noticeHours: 24, minLeadHours: 12 };

  it('needs the notice period for a move', () => {
    expect(
      proposalProblem({ ...base, mode: 'move', startsAt: hours(23), proposedStartsAt: hours(48) }),
    ).toBe('reschedule-too-late');
    expect(
      proposalProblem({ ...base, mode: 'move', startsAt: hours(25), proposedStartsAt: hours(48) }),
    ).toBeNull();
  });

  it('needs the minimum lead time for the new slot', () => {
    expect(
      proposalProblem({
        ...base,
        mode: 'replacement',
        startsAt: hours(-2),
        proposedStartsAt: hours(11),
      }),
    ).toBe('proposal-too-soon');
    expect(
      proposalProblem({
        ...base,
        mode: 'replacement',
        startsAt: hours(-2),
        proposedStartsAt: hours(13),
      }),
    ).toBeNull();
  });

  it('rejects the same time', () => {
    expect(
      proposalProblem({ ...base, mode: 'move', startsAt: hours(48), proposedStartsAt: hours(48) }),
    ).toBe('same-time');
  });
});
