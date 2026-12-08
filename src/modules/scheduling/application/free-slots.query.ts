import { Injectable } from '@nestjs/common';
import { InvalidInputError, NotFoundError } from '../../../common/errors/domain-error.js';
import { ClassesFacade } from '../../classes/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { startSlots, subtractIntervals } from '../domain/availability.js';
import type { FreeSlotsQuery, FreeSlotsView } from '../scheduling.contracts.js';
import { SchedulingRepository } from '../infrastructure/scheduling.repository.js';
import { Calendar } from './calendar.js';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MAX_RANGE_DAYS = 35;
const DEFAULT_RANGE_DAYS = 14;
const GRID_MINUTES = 30;

/** Public free start times of an Ustad (PRD §7, §8). */
@Injectable()
export class FreeSlotsQueryService {
  constructor(
    private readonly calendar: Calendar,
    private readonly repository: SchedulingRepository,
    private readonly teachers: TeachersFacade,
    private readonly classes: ClassesFacade,
    private readonly settings: SettingsFacade,
  ) {}

  async freeSlots(teacherId: string, query: FreeSlotsQuery): Promise<FreeSlotsView> {
    const teacher = await this.teachers.findSummary(teacherId);
    if (!teacher || teacher.status !== 'ACTIVE') {
      throw new NotFoundError('teacher-not-found', 'This Ustad is not available.');
    }
    const now = Date.now();
    const leadHours = await this.settings.get('booking.minLeadHours');
    const earliest = new Date(now + leadHours * HOUR_MS);
    const from = query.from && query.from > earliest ? query.from : earliest;
    const to = query.to ?? new Date(from.getTime() + DEFAULT_RANGE_DAYS * DAY_MS);
    if (to <= from) {
      throw new InvalidInputError('invalid-range', 'The end of the range must be after its start.');
    }
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
      throw new InvalidInputError(
        'range-too-long',
        `Ask for at most ${MAX_RANGE_DAYS} days at a time.`,
      );
    }
    // Monthly learners' next-period times are held for them, so they are not free.
    const [available, busy, reserved] = await Promise.all([
      this.calendar.available(teacherId, from, to),
      this.classes.busyIntervals({ teacherId }, from, to),
      this.repository.reservations({ teacherId }, from, to),
    ]);
    const free = subtractIntervals(available, [
      ...busy,
      ...reserved.map((row) => ({ start: row.startsAt, end: row.endsAt })),
    ]);
    const slots = startSlots(free, query.duration, GRID_MINUTES, from, teacher.timezone);
    return {
      teacherId,
      timezone: teacher.timezone,
      durationMinutes: query.duration,
      from: from.toISOString(),
      to: to.toISOString(),
      slots: slots.map((slot) => slot.toISOString()),
    };
  }
}
