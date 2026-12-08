import { describe, expect, it } from 'vitest';
import { generateStarts } from './schedule.js';
import { changeCutoff, firstOverlap, pairMoves } from './schedule-change.js';

describe('schedule change rules', () => {
  it('starts the new pattern at local midnight of the effective date (Asia/Karachi, no DST)', () => {
    const now = new Date('2026-12-07T05:00:00Z');
    const cutoff = changeCutoff('2026-12-10', 'Asia/Karachi', now, 24);
    expect(cutoff.toISOString()).toBe('2026-12-09T19:00:00.000Z');
  });

  it('never moves classes inside the reschedule notice window', () => {
    const now = new Date('2026-12-07T05:00:00Z');
    const cutoff = changeCutoff('2026-12-07', 'Asia/Karachi', now, 24);
    expect(cutoff.toISOString()).toBe('2026-12-08T05:00:00.000Z');
  });

  it('uses the wall clock of a daylight-saving zone', () => {
    const now = new Date('2027-03-01T00:00:00Z');
    // Midnight in London is 00:00Z before the spring change and 23:00Z the day before after it.
    expect(changeCutoff('2027-03-20', 'Europe/London', now, 0).toISOString()).toBe(
      '2027-03-20T00:00:00.000Z',
    );
    expect(changeCutoff('2027-04-02', 'Europe/London', now, 0).toISOString()).toBe(
      '2027-04-01T23:00:00.000Z',
    );
  });

  it('pairs classes with new times in order and skips classes already at their time', () => {
    const a = { id: 'a', startsAt: new Date('2026-12-14T13:00:00Z') };
    const b = { id: 'b', startsAt: new Date('2026-12-16T13:00:00Z') };
    const moves = pairMoves(
      [b, a],
      [new Date('2026-12-16T13:00:00Z'), new Date('2026-12-15T14:00:00Z')],
    );
    expect(moves).toEqual([
      { sessionId: 'a', from: a.startsAt, to: new Date('2026-12-15T14:00:00Z') },
    ]);
    expect(pairMoves([a, b], [new Date('2026-12-15T14:00:00Z')])).toBeNull();
  });

  it('keeps 18:00 local across the DST change when generating the new pattern', () => {
    const starts = generateStarts({
      slots: [{ weekday: 1, startMinute: 18 * 60 }],
      timezone: 'Europe/London',
      fromDate: '2027-03-22',
      count: 2,
      durationMinutes: 30,
      notBefore: new Date('2027-03-01T00:00:00Z'),
      blocked: [],
      maxDays: 14,
    });
    expect(starts.map((start) => start.toISOString())).toEqual([
      '2027-03-22T18:00:00.000Z',
      '2027-03-29T17:00:00.000Z',
    ]);
  });

  it('finds the first new time that clashes with a taken one', () => {
    const taken = [
      { start: new Date('2026-12-15T14:00:00Z'), end: new Date('2026-12-15T14:30:00Z') },
    ];
    const free = { start: new Date('2026-12-15T13:00:00Z'), end: new Date('2026-12-15T13:30:00Z') };
    const clash = {
      start: new Date('2026-12-15T14:15:00Z'),
      end: new Date('2026-12-15T14:45:00Z'),
    };
    expect(firstOverlap([free], taken)).toBeNull();
    expect(firstOverlap([free, clash], taken)).toBe(clash);
  });
});
