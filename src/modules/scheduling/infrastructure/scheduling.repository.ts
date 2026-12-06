import { Injectable } from '@nestjs/common';
import type {
  AvailabilityException,
  AvailabilityRule,
  ExceptionKind,
  Holiday,
} from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

@Injectable()
export class SchedulingRepository {
  constructor(private readonly prisma: PrismaService) {}

  rules(teacherId: string): Promise<AvailabilityRule[]> {
    return this.prisma.availabilityRule.findMany({
      where: { teacherId },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
  }

  async replaceRules(
    tx: Tx,
    teacherId: string,
    timezone: string,
    windows: readonly { weekday: number; startMinute: number; endMinute: number }[],
  ): Promise<void> {
    await tx.availabilityRule.deleteMany({ where: { teacherId } });
    if (windows.length > 0) {
      await tx.availabilityRule.createMany({
        data: windows.map((window) => ({ teacherId, timezone, ...window })),
      });
    }
  }

  exceptions(teacherId: string, from: Date, to: Date): Promise<AvailabilityException[]> {
    return this.prisma.availabilityException.findMany({
      where: { teacherId, startsAt: { lt: to }, endsAt: { gt: from } },
      orderBy: { startsAt: 'asc' },
    });
  }

  createException(
    tx: Tx,
    data: {
      teacherId: string;
      kind: ExceptionKind;
      startsAt: Date;
      endsAt: Date;
      reason: string | null;
    },
  ): Promise<AvailabilityException> {
    return tx.availabilityException.create({ data });
  }

  findException(id: string): Promise<AvailabilityException | null> {
    return this.prisma.availabilityException.findUnique({ where: { id } });
  }

  async deleteException(tx: Tx, id: string): Promise<void> {
    await tx.availabilityException.delete({ where: { id } });
  }

  /** Holidays overlapping the date range (inclusive, ISO dates as DATE values). */
  holidays(fromDate: Date, toDate: Date): Promise<Holiday[]> {
    return this.prisma.holiday.findMany({
      where: { startsOn: { lte: toDate }, endsOn: { gte: fromDate } },
      orderBy: { startsOn: 'asc' },
    });
  }

  holidaysFrom(fromDate: Date, limit: number): Promise<Holiday[]> {
    return this.prisma.holiday.findMany({
      where: { endsOn: { gte: fromDate } },
      orderBy: { startsOn: 'asc' },
      take: limit,
    });
  }

  createHoliday(
    tx: Tx,
    data: {
      name: string;
      nameUr: string | null;
      startsOn: Date;
      endsOn: Date;
      createdById: string;
    },
  ): Promise<Holiday> {
    return tx.holiday.create({ data });
  }

  findHoliday(id: string): Promise<Holiday | null> {
    return this.prisma.holiday.findUnique({ where: { id } });
  }

  async deleteHoliday(tx: Tx, id: string): Promise<void> {
    await tx.holiday.delete({ where: { id } });
  }
}
