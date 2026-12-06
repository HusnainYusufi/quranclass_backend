import { describe, expect, it } from 'vitest';
import { boardBucket } from './moderation.use-cases.js';
import { percentile } from './quality.use-cases.js';
import { presence } from './views.js';

const at = (minute: number) => new Date(Date.UTC(2026, 0, 5, 16, minute));

describe('presence', () => {
  it('counts the guardian as the learner side and keeps observers apart', () => {
    expect(
      presence([
        { role: 'USTAD', type: 'JOINED', occurredAt: at(0) },
        { role: 'GUARDIAN', type: 'JOINED', occurredAt: at(1) },
        { role: 'OBSERVER', type: 'JOINED', occurredAt: at(2) },
      ]),
    ).toEqual({ ustad: true, student: true, observers: 1 });
  });

  it('stays present while a second device is still connected', () => {
    expect(
      presence([
        { role: 'STUDENT', type: 'JOINED', occurredAt: at(0) },
        { role: 'STUDENT', type: 'JOINED', occurredAt: at(1) },
        { role: 'STUDENT', type: 'LEFT', occurredAt: at(2) },
      ]).student,
    ).toBe(true);
  });

  it('orders events by time, a join before a leave at the same instant', () => {
    expect(
      presence([
        { role: 'USTAD', type: 'LEFT', occurredAt: at(5) },
        { role: 'USTAD', type: 'JOINED', occurredAt: at(5) },
        { role: 'USTAD', type: 'JOINED', occurredAt: at(0) },
      ]).ustad,
    ).toBe(true);
  });

  it('never goes below zero on a stray leave', () => {
    expect(
      presence([
        { role: 'USTAD', type: 'LEFT', occurredAt: at(0) },
        { role: 'USTAD', type: 'JOINED', occurredAt: at(1) },
      ]).ustad,
    ).toBe(true);
  });
});

describe('boardBucket', () => {
  const now = at(30);

  it('puts a scheduled class in waiting once its room has opened', () => {
    expect(boardBucket({ status: 'SCHEDULED', startsAt: at(35) }, now, 5)).toBe('waiting');
    expect(boardBucket({ status: 'SCHEDULED', startsAt: at(36) }, now, 5)).toBe('upcoming');
  });

  it('maps live and missed statuses, and hides the rest', () => {
    expect(boardBucket({ status: 'IN_PROGRESS', startsAt: at(0) }, now, 5)).toBe('live');
    expect(boardBucket({ status: 'WAITING_FOR_STUDENT', startsAt: at(0) }, now, 5)).toBe('waiting');
    expect(boardBucket({ status: 'USTAD_NO_SHOW', startsAt: at(0) }, now, 5)).toBe('missed');
    expect(boardBucket({ status: 'COMPLETED', startsAt: at(0) }, now, 5)).toBeNull();
  });
});

describe('percentile', () => {
  it('uses the nearest-rank method', () => {
    const values = Array.from({ length: 20 }, (_, index) => index + 1);
    expect(percentile(values, 95)).toBe(19);
    expect(percentile(values, 50)).toBe(10);
    expect(percentile([42], 95)).toBe(42);
    expect(percentile([], 95)).toBeNull();
  });
});
