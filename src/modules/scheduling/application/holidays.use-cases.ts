import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { ConflictError, NotFoundError } from '../../../common/errors/domain-error.js';
import { dateOnly, toIsoDate, utcToZoned } from '../../../common/time/zoned.js';
import type { Holiday } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { holidayInterval } from '../domain/availability.js';
import { SchedulingRepository } from '../infrastructure/scheduling.repository.js';
import {
  type CreateHolidayBody,
  type HolidayCreatedView,
  HOLIDAY_TIMEZONE,
  type HolidayListQuery,
  type HolidayView,
} from '../scheduling.contracts.js';
import { ConflictFinder } from './conflicts.js';

/** At most this many clashing classes are listed in a 409 answer. */
const CONFLICT_SAMPLE = 20;

const LIST_LIMIT = 100;

/** Platform-wide days off, such as Eid (PRD §8). */
@Injectable()
export class HolidaysUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SchedulingRepository,
    private readonly audit: AuditFacade,
    private readonly conflicts: ConflictFinder,
    private readonly events: EventBus,
  ) {}

  async list(query: HolidayListQuery): Promise<HolidayView[]> {
    const from = query.from ?? utcToZoned(new Date(), HOLIDAY_TIMEZONE).date;
    const rows = await this.repository.holidaysFrom(dateOnly(from), LIST_LIMIT);
    return rows.map(toHolidayView);
  }

  /**
   * Adds a platform holiday. Classes already booked on those days are not
   * dropped silently (PRD §8): staff confirm, then every Ustad and learner
   * affected is asked to agree a new time.
   */
  async create(actor: Actor, body: CreateHolidayBody): Promise<HolidayCreatedView> {
    const clashes = await this.conflicts.inRange(
      {},
      holidayInterval(body.startsOn, body.endsOn, HOLIDAY_TIMEZONE),
      'HOLIDAY',
    );
    if (clashes.length > 0 && !body.acknowledgeConflicts) {
      throw new ConflictError(
        'holiday-conflicts-classes',
        `${clashes.length} booked classes fall on these days. Confirm to add the holiday and ask to move them.`,
        { count: clashes.length, conflicts: clashes.slice(0, CONFLICT_SAMPLE) },
      );
    }
    const holiday = await this.prisma.$transaction(async (tx) => {
      const created = await this.repository.createHoliday(tx, {
        name: body.name,
        nameUr: body.nameUr ?? null,
        startsOn: dateOnly(body.startsOn),
        endsOn: dateOnly(body.endsOn),
        createdById: actor.userId,
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'holiday.created',
          entityType: 'holiday',
          entityId: created.id,
          metadata: {
            name: body.name,
            startsOn: body.startsOn,
            endsOn: body.endsOn,
            conflicts: clashes.length,
          },
        },
        tx,
      );
      const byTeacher = new Map<string, string[]>();
      for (const clash of clashes) {
        byTeacher.set(clash.teacherId, [
          ...(byTeacher.get(clash.teacherId) ?? []),
          clash.sessionId,
        ]);
      }
      for (const [teacherId, sessionIds] of byTeacher) {
        await this.events.publish(tx, 'availability.sessions_conflict', {
          teacherId,
          source: 'HOLIDAY',
          sessionIds,
        });
      }
      return created;
    });
    return { ...toHolidayView(holiday), conflictingClasses: clashes.length };
  }

  async remove(actor: Actor, holidayId: string): Promise<void> {
    const holiday = await this.repository.findHoliday(holidayId);
    if (!holiday) {
      throw new NotFoundError('holiday-not-found', 'The holiday does not exist.');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.repository.deleteHoliday(tx, holidayId);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'holiday.deleted',
          entityType: 'holiday',
          entityId: holidayId,
          metadata: { name: holiday.name },
        },
        tx,
      );
    });
  }
}

function toHolidayView(holiday: Holiday): HolidayView {
  return {
    id: holiday.id,
    name: holiday.name,
    nameUr: holiday.nameUr,
    startsOn: toIsoDate(holiday.startsOn),
    endsOn: toIsoDate(holiday.endsOn),
  };
}
