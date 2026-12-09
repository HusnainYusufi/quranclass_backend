import { Injectable } from '@nestjs/common';
import type { Prisma, TeacherProfile, TeacherStatus } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

const publicInclude = {
  qualifications: {
    where: { verifiedAt: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: { type: true, title: true, institution: true, year: true },
  },
} satisfies Prisma.TeacherProfileInclude;

export type PublicTeacher = Prisma.TeacherProfileGetPayload<{ include: typeof publicInclude }>;

@Injectable()
export class TeacherRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string, tx: Tx = this.prisma): Promise<TeacherProfile | null> {
    return tx.teacherProfile.findUnique({ where: { id } });
  }

  findByUserId(userId: string, tx: Tx = this.prisma): Promise<TeacherProfile | null> {
    return tx.teacherProfile.findUnique({ where: { userId } });
  }

  findActivePublic(id: string): Promise<PublicTeacher | null> {
    return this.prisma.teacherProfile.findFirst({
      where: { id, status: 'ACTIVE' },
      include: publicInclude,
    });
  }

  list(where: Prisma.TeacherProfileWhereInput, cursor: string | undefined, limit: number) {
    return this.prisma.teacherProfile.findMany({
      where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: limit + 1,
    });
  }

  /**
   * The few columns marketplace search filters and sorts on, for every match
   * of `where` (ACTIVE Ustads only, so a small set). Weekly windows only when
   * a day or time filter needs them.
   */
  catalogCandidates(where: Prisma.TeacherProfileWhereInput, withWindows: boolean) {
    return this.prisma.teacherProfile.findMany({
      where,
      select: {
        id: true,
        rank: true,
        ratingSum: true,
        ratingCount: true,
        completedClasses: true,
        yearsExperience: true,
        hourlyRateMinor: true,
        monthlyRateMinor: true,
        publishedAt: true,
        approvedAt: true,
        ...(withWindows
          ? {
              availabilityRules: {
                select: { weekday: true, startMinute: true, endMinute: true, timezone: true },
              },
            }
          : {}),
      },
    });
  }

  findManyByIds(ids: readonly string[]): Promise<TeacherProfile[]> {
    return this.prisma.teacherProfile.findMany({ where: { id: { in: [...ids] } } });
  }

  upsertApplicant(userId: string, displayName: string, gender: TeacherProfile['gender'], tx: Tx) {
    return tx.teacherProfile.upsert({
      where: { userId },
      create: { userId, displayName, gender },
      update: {},
    });
  }

  /** Rates in force for new bookings; existing bookings keep their price snapshot. */
  async setRates(
    id: string,
    rates: { hourlyRateMinor: number | null; monthlyRateMinor: number | null },
    tx: Tx,
  ): Promise<void> {
    await tx.teacherProfile.update({ where: { id }, data: rates });
  }

  /** Compare-and-set on status. @returns false when someone changed it first. */
  async updateIfStatus(
    id: string,
    from: readonly TeacherStatus[],
    data: Prisma.TeacherProfileUncheckedUpdateManyInput,
    tx: Tx = this.prisma,
  ): Promise<boolean> {
    const result = await tx.teacherProfile.updateMany({
      where: { id, status: { in: [...from] } },
      data,
    });
    return result.count === 1;
  }
}
