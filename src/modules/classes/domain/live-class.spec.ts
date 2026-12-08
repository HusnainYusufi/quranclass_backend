import { describe, expect, it } from 'vitest';
import type { PresenceRole } from './session-status.js';
import {
  ageOn,
  containsLink,
  disputeBlock,
  isEarlyEnd,
  type LatePolicy,
  lateNotices,
} from './live-class.js';

const start = new Date('2026-12-07T13:00:00Z');
const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const policy: LatePolicy = { nudgeMinutes: 3, lateThresholdMinutes: 5, graceMinutes: 10 };
const set = (...roles: PresenceRole[]) => new Set<PresenceRole>(roles);

describe('lateNotices', () => {
  const state = (joined: PresenceRole[], connected: PresenceRole[], sent = false) => ({
    startsAt: start,
    joined: set(...joined),
    connected: set(...connected),
    nudgeSent: sent,
    alertSent: sent,
  });

  it('tells the learner their Ustad is waiting once the nudge time passes', () => {
    expect(lateNotices(state(['USTAD'], ['USTAD']), policy, at(2))).toEqual({
      nudge: null,
      staffAlert: false,
    });
    expect(lateNotices(state(['USTAD'], ['USTAD']), policy, at(3))).toEqual({
      nudge: 'STUDENT',
      staffAlert: false,
    });
  });

  it('tells the Ustad their student is waiting, and staff once the Ustad is late', () => {
    expect(lateNotices(state(['STUDENT'], ['STUDENT']), policy, at(4))).toEqual({
      nudge: 'USTAD',
      staffAlert: false,
    });
    expect(lateNotices(state(['STUDENT'], ['STUDENT']), policy, at(5)).staffAlert).toBe(true);
  });

  it('alerts staff about an absent Ustad even when nobody is waiting', () => {
    expect(lateNotices(state([], []), policy, at(6))).toEqual({ nudge: null, staffAlert: true });
  });

  it('sends nothing twice, nothing once both are in, and nothing after the no-show deadline', () => {
    expect(lateNotices(state(['STUDENT'], ['STUDENT'], true), policy, at(6))).toEqual({
      nudge: null,
      staffAlert: false,
    });
    expect(lateNotices(state(['USTAD', 'STUDENT'], ['USTAD', 'STUDENT']), policy, at(6))).toEqual({
      nudge: null,
      staffAlert: false,
    });
    expect(lateNotices(state(['STUDENT'], ['STUDENT']), policy, at(10))).toEqual({
      nudge: null,
      staffAlert: false,
    });
  });
});

describe('disputeBlock', () => {
  const finalizedAt = new Date('2026-12-07T14:00:00Z');
  const hoursLater = (hours: number) => new Date(finalizedAt.getTime() + hours * 3_600_000);

  it('allows a dispute of a final outcome inside the window', () => {
    for (const status of ['COMPLETED', 'STUDENT_NO_SHOW', 'USTAD_NO_SHOW'] as const) {
      expect(
        disputeBlock({ status, finalizedAt, disputedAt: null }, 72, hoursLater(71)),
      ).toBeNull();
    }
  });

  it('refuses unfinished, already reviewed, cancelled, repeated and late disputes', () => {
    expect(
      disputeBlock(
        { status: 'IN_PROGRESS', finalizedAt: null, disputedAt: null },
        72,
        hoursLater(1),
      ),
    ).toBe('class-not-finished');
    expect(
      disputeBlock({ status: 'INTERRUPTED', finalizedAt, disputedAt: null }, 72, hoursLater(1)),
    ).toBe('class-already-under-review');
    expect(
      disputeBlock({ status: 'CANCELLED', finalizedAt, disputedAt: null }, 72, hoursLater(1)),
    ).toBe('class-not-disputable');
    expect(
      disputeBlock(
        { status: 'COMPLETED', finalizedAt, disputedAt: hoursLater(1) },
        72,
        hoursLater(2),
      ),
    ).toBe('class-already-disputed');
    expect(
      disputeBlock({ status: 'COMPLETED', finalizedAt, disputedAt: null }, 72, hoursLater(73)),
    ).toBe('dispute-window-closed');
  });
});

describe('chat and ending helpers', () => {
  it('spots links and contact handles that move a chat off the platform', () => {
    expect(containsLink('see https://example.com/x')).toBe(true);
    expect(containsLink('www.example.org')).toBe(true);
    expect(containsLink('message me on wa.me/923001234567')).toBe(true);
    expect(containsLink('mysite.pk')).toBe(true);
    expect(containsLink('Please revise ayah 5 to 10 again.')).toBe(false);
    expect(containsLink('JazakAllah khair. See you tomorrow.')).toBe(false);
  });

  it('works out age in whole years and whether an end is early', () => {
    expect(ageOn(new Date('2012-12-08'), new Date('2026-12-07'))).toBe(13);
    expect(ageOn(new Date('2012-12-07'), new Date('2026-12-07'))).toBe(14);
    expect(isEarlyEnd({ endsAt: at(30) }, at(29))).toBe(true);
    expect(isEarlyEnd({ endsAt: at(30) }, at(30))).toBe(false);
  });
});
