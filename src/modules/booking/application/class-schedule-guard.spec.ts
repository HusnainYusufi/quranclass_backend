import { describe, expect, it } from 'vitest';
import type { Interval } from '../../../common/time/zoned.js';
import type { SchedulingFacade } from '../../scheduling/index.js';
import type { AgreementTermsService } from './agreement-terms.service.js';
import { BookingClassScheduleGuard } from './class-schedule-guard.js';

const at = (iso: string) => new Date(iso);
const slot = { start: at('2026-12-10T13:00:00Z'), end: at('2026-12-10T13:30:00Z') };

function guard(state: {
  blocked?: boolean;
  covered?: boolean;
  learnerOff?: Interval[];
  held?: Interval[];
}) {
  const scheduling = {
    hitsBlocked: () => Promise.resolve(state.blocked ?? false),
    coversAll: () => Promise.resolve(state.covered ?? true),
    learnerBlockedRanges: () => Promise.resolve(state.learnerOff ?? []),
    reservedIntervals: () => Promise.resolve(state.held ?? []),
  } as unknown as SchedulingFacade;
  const terms = {
    forBooking: () =>
      Promise.resolve({
        cancellationNoticeHours: 24,
        rescheduleNoticeHours: 12,
        graceMinutes: 10,
        studentNoShowPaysTeacher: true,
      }),
  } as unknown as AgreementTermsService;
  return new BookingClassScheduleGuard(terms, scheduling);
}

const move = (proposedBy: 'ustad' | 'learner') => ({
  bookingId: 'b',
  teacherId: 't',
  studentId: 's',
  startsAt: slot.start,
  endsAt: slot.end,
  proposedBy,
});

describe('BookingClassScheduleGuard', () => {
  it('reads the notice period from the accepted agreement', async () => {
    await expect(guard({}).rescheduleNoticeHours('b')).resolves.toBe(12);
  });

  it('allows a free time inside the Ustad’s hours', async () => {
    await expect(guard({}).moveProblem(move('learner'))).resolves.toBeNull();
  });

  it('keeps learners inside the Ustad’s teaching hours', async () => {
    await expect(guard({ covered: false }).moveProblem(move('learner'))).resolves.toBe(
      'outside-availability',
    );
    // The Ustad may offer a time outside their usual weekly hours.
    await expect(guard({ covered: false }).moveProblem(move('ustad'))).resolves.toBeNull();
  });

  it('never allows the Ustad’s time off or a holiday', async () => {
    await expect(guard({ blocked: true }).moveProblem(move('ustad'))).resolves.toBe(
      'outside-availability',
    );
  });

  it('keeps the Ustad off the learner’s time off', async () => {
    await expect(guard({ learnerOff: [slot] }).moveProblem(move('ustad'))).resolves.toBe(
      'learner-time-off',
    );
  });

  it('respects times held for another booking’s next period', async () => {
    await expect(guard({ held: [slot] }).moveProblem(move('learner'))).resolves.toBe(
      'slot-unavailable',
    );
  });
});
