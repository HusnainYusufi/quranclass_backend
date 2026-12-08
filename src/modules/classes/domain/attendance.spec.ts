import { describe, expect, it } from 'vitest';
import {
  type AttendancePolicy,
  connectedIntervals,
  decide,
  type PresenceEvent,
  summarize,
} from './attendance.js';

const policy: AttendancePolicy = {
  graceMinutes: 10,
  lateThresholdMinutes: 5,
  minEligiblePercent: 80,
};
const start = new Date('2026-12-07T13:00:00Z');
const session = { startsAt: start, endsAt: at(30), durationMinutes: 30 };

/** Minutes (may be fractional or negative) after the scheduled start. */
function at(minutes: number): Date {
  return new Date(start.getTime() + minutes * 60_000);
}
const join = (role: 'USTAD' | 'STUDENT', minute: number): PresenceEvent => ({
  role,
  type: 'JOINED',
  at: at(minute),
});
const leave = (role: 'USTAD' | 'STUDENT', minute: number): PresenceEvent => ({
  role,
  type: 'LEFT',
  at: at(minute),
});

function outcome(events: PresenceEvent[], nowMinute: number) {
  const now = at(nowMinute);
  const summary = summarize(session, events, policy, now);
  return { summary, decision: decide(session, summary, policy, now) };
}

describe('connectedIntervals', () => {
  it('counts two devices of one party once and merges back-to-back intervals', () => {
    const intervals = connectedIntervals(
      [join('USTAD', 0), join('USTAD', 5), leave('USTAD', 6), leave('USTAD', 20)],
      'USTAD',
      at(40),
    );
    expect(intervals).toEqual([{ start: at(0), end: at(20) }]);
  });

  it('keeps an interval open until `until` when the leave event is missing', () => {
    expect(connectedIntervals([join('STUDENT', 2)], 'STUDENT', at(12))).toEqual([
      { start: at(2), end: at(12) },
    ]);
  });

  it('ignores a leave without a join', () => {
    expect(connectedIntervals([leave('USTAD', 1), join('USTAD', 2)], 'USTAD', at(3))).toEqual([
      { start: at(2), end: at(3) },
    ]);
  });
});

describe('attendance decision (PRD §12)', () => {
  it('waits until the grace period has passed', () => {
    expect(outcome([join('USTAD', 0)], 9.9).decision).toEqual({ final: false });
  });

  it('completes an on-time class', () => {
    const { summary, decision } = outcome(
      [join('USTAD', -3), join('STUDENT', 0), leave('STUDENT', 30), leave('USTAD', 30)],
      31,
    );
    expect(decision).toEqual({ final: true, status: 'COMPLETED', reason: null });
    expect(summary.overlapSeconds).toBe(1800);
    expect(summary.ustad.lateSeconds).toBe(0);
    expect(summary.startedAt).toEqual(at(0));
    expect(summary.interruptions).toBe(0);
  });

  it('does not count time before the scheduled start toward the class', () => {
    const { summary } = outcome([join('USTAD', -8), join('STUDENT', -8)], 5);
    expect(summary.overlapSeconds).toBe(300);
  });

  it('marks a student who never joined as a no-show at start + grace', () => {
    expect(outcome([join('USTAD', 0)], 10).decision).toEqual({
      final: true,
      status: 'STUDENT_NO_SHOW',
      reason: 'student-no-show',
    });
  });

  it('marks an Ustad who joined after the grace period as a no-show', () => {
    expect(outcome([join('STUDENT', 0), join('USTAD', 11)], 12).decision).toMatchObject({
      status: 'USTAD_NO_SHOW',
    });
  });

  it('marks both absent for review', () => {
    expect(outcome([], 10).decision).toMatchObject({ status: 'BOTH_ABSENT' });
  });

  it('records lateness beyond the threshold, and lets a late class run over', () => {
    const { summary, decision } = outcome(
      [join('STUDENT', 0), join('USTAD', 7), leave('USTAD', 37), leave('STUDENT', 37)],
      38,
    );
    expect(summary.ustad.lateSeconds).toBe(420);
    expect(summary.ustad.late).toBe(true);
    expect(summary.student.late).toBe(false);
    expect(summary.overlapSeconds).toBe(1800);
    expect(decision).toMatchObject({ status: 'COMPLETED' });
  });

  it('sends a class that ended early without drops to review', () => {
    const events = [join('USTAD', 0), join('STUDENT', 0), leave('STUDENT', 20), leave('USTAD', 21)];
    expect(outcome(events, 25).decision).toEqual({ final: false });
    expect(outcome(events, 30).decision).toEqual({
      final: true,
      status: 'UNDER_REVIEW',
      reason: 'early-end',
    });
  });

  it('never treats a disconnect followed by a reconnect as absence', () => {
    const { summary, decision } = outcome(
      [
        join('USTAD', 0),
        join('STUDENT', 0),
        leave('STUDENT', 10),
        join('STUDENT', 11),
        leave('STUDENT', 30),
        leave('USTAD', 30),
      ],
      31,
    );
    expect(summary.interruptions).toBe(1);
    expect(summary.student.reconnects).toBe(1);
    expect(decision).toMatchObject({ status: 'COMPLETED' });
  });

  it('marks a class cut short by connection drops as interrupted', () => {
    const events = [
      join('USTAD', 0),
      join('STUDENT', 0),
      leave('STUDENT', 8),
      join('STUDENT', 20),
      leave('STUDENT', 30),
      leave('USTAD', 30),
    ];
    expect(outcome(events, 30).decision).toEqual({
      final: true,
      status: 'INTERRUPTED',
      reason: 'interrupted',
    });
  });

  it('does not count a drop before the start as an interruption', () => {
    const { summary } = outcome(
      [join('USTAD', -6), leave('USTAD', -4), join('USTAD', -2), join('STUDENT', 0)],
      5,
    );
    expect(summary.ustad.reconnects).toBe(0);
  });

  it('completes early once the required overlap is reached and everyone has left', () => {
    const events = [join('USTAD', 0), join('STUDENT', 0), leave('STUDENT', 25), leave('USTAD', 25)];
    expect(outcome(events, 26).decision).toMatchObject({ status: 'COMPLETED' });
  });

  it('waits while someone is still connected after the scheduled end', () => {
    const events = [join('USTAD', 0), join('STUDENT', 0), leave('STUDENT', 20)];
    expect(outcome(events, 35).decision).toEqual({ final: false });
    expect(outcome(events, 40).decision).toMatchObject({ status: 'UNDER_REVIEW' });
  });

  it('reports who is connected now', () => {
    const { summary } = outcome([join('USTAD', 0), join('STUDENT', 0), leave('STUDENT', 4)], 5);
    expect(summary.ustad.connectedNow).toBe(true);
    expect(summary.student.connectedNow).toBe(false);
  });
});

describe('decide after the Ustad ends the class', () => {
  const ended = (events: PresenceEvent[], endMinute: number, nowMinute: number) => {
    const now = at(nowMinute);
    const summary = summarize(session, events, policy, now);
    return decide(session, summary, policy, now, at(endMinute));
  };

  it('completes at once when the overlap is already enough', () => {
    const events = [join('USTAD', 0), join('STUDENT', 0), leave('USTAD', 26), leave('STUDENT', 26)];
    expect(ended(events, 26, 26)).toEqual({ final: true, status: 'COMPLETED', reason: null });
  });

  it('sends a short class ended early to review instead of waiting for the scheduled end', () => {
    const events = [join('USTAD', 0), join('STUDENT', 1), leave('USTAD', 12), leave('STUDENT', 12)];
    expect(ended(events, 12, 12)).toEqual({
      final: true,
      status: 'UNDER_REVIEW',
      reason: 'ended-early-by-ustad',
    });
  });

  it('waits while someone is still connected', () => {
    const events = [join('USTAD', 0), join('STUDENT', 1), leave('USTAD', 12)];
    expect(ended(events, 12, 12)).toEqual({ final: false });
  });
});
