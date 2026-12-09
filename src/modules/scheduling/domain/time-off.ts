import { addDays, type IsoDate } from '../../../common/time/zoned.js';

/** Learner time off can be set up to this many days ahead. */
export const TIME_OFF_MAX_AHEAD_DAYS = 365;
/** One entry covers at most this many days. */
export const TIME_OFF_MAX_LENGTH_DAYS = 120;

export type TimeOffProblem = 'time-off-in-past' | 'time-off-too-far' | 'time-off-too-long';

/**
 * Checks a learner's time off, given as inclusive local dates, against
 * today's local date in their time zone.
 */
export function timeOffProblem(input: {
  readonly startsOn: IsoDate;
  readonly endsOn: IsoDate;
  readonly today: IsoDate;
}): TimeOffProblem | null {
  if (input.endsOn < input.today) {
    return 'time-off-in-past';
  }
  if (input.startsOn > addDays(input.today, TIME_OFF_MAX_AHEAD_DAYS)) {
    return 'time-off-too-far';
  }
  if (input.endsOn > addDays(input.startsOn, TIME_OFF_MAX_LENGTH_DAYS - 1)) {
    return 'time-off-too-long';
  }
  return null;
}
