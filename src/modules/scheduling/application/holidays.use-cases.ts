import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { dateOnly, toIsoDate, utcToZoned } from '../../../common/time/zoned.js';
import type { Holiday } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SchedulingRepository } from '../infrastructure/scheduling.repository.js';
import {
  type CreateHolidayBody,
  HOLIDAY_TIMEZONE,
  type HolidayListQuery,
  type HolidayView,
} from '../scheduling.contracts.js';

const LIST_LIMIT = 100;

/** Platform-wide days off, such as Eid (PRD §8). */
@Injectable()
export class HolidaysUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SchedulingRepository,
    private readonly audit: AuditFacade,
  ) {}

  async list(query: HolidayListQuery): Promise<HolidayView[]> {
    const from = query.from ?? utcToZoned(new Date(), HOLIDAY_TIMEZONE).date;
    const rows = await this.repository.holidaysFrom(dateOnly(from), LIST_LIMIT);
    return rows.map(toHolidayView);
  }

  async create(actor: Actor, body: CreateHolidayBody): Promise<HolidayView> {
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
          metadata: { name: body.name, startsOn: body.startsOn, endsOn: body.endsOn },
        },
        tx,
      );
      return created;
    });
    return toHolidayView(holiday);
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
