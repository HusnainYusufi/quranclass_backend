import { describe, expect, it } from 'vitest';
import { compareLearners, summarizeLearners } from './teacher-learners.js';

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

describe('summarizeLearners', () => {
  it('groups bookings per learner and marks current ones active', () => {
    const result = summarizeLearners([
      { studentId: 's1', status: 'COMPLETED', createdAt: day(5) },
      { studentId: 's1', status: 'CONFIRMED', createdAt: day(9) },
      { studentId: 's2', status: 'CANCELLED', createdAt: day(3) },
      { studentId: 's3', status: 'PAST_DUE', createdAt: day(7) },
    ]);
    expect(result).toEqual([
      { studentId: 's1', status: 'ACTIVE', activeBookings: 1, pastBookings: 1, since: day(5) },
      { studentId: 's2', status: 'PAST', activeBookings: 0, pastBookings: 1, since: day(3) },
      { studentId: 's3', status: 'ACTIVE', activeBookings: 1, pastBookings: 0, since: day(7) },
    ]);
  });

  it('keeps the earliest booking date whatever the order', () => {
    const [learner] = summarizeLearners([
      { studentId: 's1', status: 'CONFIRMED', createdAt: day(9) },
      { studentId: 's1', status: 'COMPLETED', createdAt: day(2) },
    ]);
    expect(learner?.since).toEqual(day(2));
  });
});

describe('compareLearners', () => {
  it('puts active learners first, then the soonest class, then names', () => {
    const rows = [
      { status: 'PAST' as const, nextClassAt: null, fullName: 'Ali' },
      { status: 'ACTIVE' as const, nextClassAt: null, fullName: 'Bilal' },
      { status: 'ACTIVE' as const, nextClassAt: day(4), fullName: 'Zara' },
      { status: 'ACTIVE' as const, nextClassAt: day(2), fullName: 'Hina' },
      { status: 'ACTIVE' as const, nextClassAt: null, fullName: 'Amna' },
    ];
    expect(rows.sort(compareLearners).map((row) => row.fullName)).toEqual([
      'Hina',
      'Zara',
      'Amna',
      'Bilal',
      'Ali',
    ]);
  });
});
