import { Injectable } from '@nestjs/common';
import type {
  ApplicationStatus,
  Prisma,
  TeacherApplication,
} from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

export const applicationInclude = {
  teacher: {
    include: {
      documents: { include: { file: true }, orderBy: { createdAt: 'asc' } },
      qualifications: { orderBy: { createdAt: 'asc' } },
      payoutAccounts: { where: { isDefault: true }, take: 1 },
    },
  },
  verificationChecks: { orderBy: { type: 'asc' } },
  interviews: { include: { assessment: true }, orderBy: { scheduledAt: 'desc' } },
} satisfies Prisma.TeacherApplicationInclude;

const interviewWithApplicant = {
  assessment: true,
  application: { select: { teacherId: true, displayName: true, status: true } },
} satisfies Prisma.InterviewInclude;

export type InterviewWithApplicant = Prisma.InterviewGetPayload<{
  include: typeof interviewWithApplicant;
}>;

/** An application with everything needed to show or decide it. */
export type FullApplication = Prisma.TeacherApplicationGetPayload<{
  include: typeof applicationInclude;
}>;

@Injectable()
export class ApplicationRepository {
  constructor(private readonly prisma: PrismaService) {}

  findFull(id: string, tx: Tx = this.prisma): Promise<FullApplication | null> {
    return tx.teacherApplication.findUnique({ where: { id }, include: applicationInclude });
  }

  findLatestForUser(userId: string): Promise<FullApplication | null> {
    return this.prisma.teacherApplication.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: applicationInclude,
    });
  }

  findLatestForTeacher(teacherId: string, tx: Tx = this.prisma): Promise<FullApplication | null> {
    return tx.teacherApplication.findFirst({
      where: { teacherId },
      orderBy: { createdAt: 'desc' },
      include: applicationInclude,
    });
  }

  findOpenForTeacher(
    teacherId: string,
    open: readonly ApplicationStatus[],
  ): Promise<TeacherApplication | null> {
    return this.prisma.teacherApplication.findFirst({
      where: { teacherId, status: { in: [...open] } },
    });
  }

  findLastRejected(teacherId: string): Promise<TeacherApplication | null> {
    return this.prisma.teacherApplication.findFirst({
      where: { teacherId, status: 'REJECTED' },
      orderBy: { decidedAt: 'desc' },
    });
  }

  list(where: Prisma.TeacherApplicationWhereInput, cursor: string | undefined, limit: number) {
    return this.prisma.teacherApplication.findMany({
      where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: limit + 1,
    });
  }

  /**
   * Interviews in schedule order, keyset-paged on (scheduledAt, id): the
   * cursor is the last interview id of the previous page.
   */
  async listInterviews(
    where: Prisma.InterviewWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<InterviewWithApplicant[]> {
    let after: Prisma.InterviewWhereInput = {};
    if (cursor) {
      const last = await this.prisma.interview.findUnique({
        where: { id: cursor },
        select: { scheduledAt: true },
      });
      if (last) {
        after = {
          OR: [
            { scheduledAt: { gt: last.scheduledAt } },
            { scheduledAt: last.scheduledAt, id: { gt: cursor } },
          ],
        };
      }
    }
    return this.prisma.interview.findMany({
      where: { AND: [where, after] },
      include: interviewWithApplicant,
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
  }

  create(data: Prisma.TeacherApplicationUncheckedCreateInput, tx: Tx): Promise<TeacherApplication> {
    return tx.teacherApplication.create({ data });
  }

  /**
   * Compare-and-set: updates only while the application is in one of `from`.
   * @returns false when someone changed it first.
   */
  async updateIfStatus(
    id: string,
    from: readonly ApplicationStatus[],
    data: Prisma.TeacherApplicationUncheckedUpdateManyInput,
    tx: Tx = this.prisma,
  ): Promise<boolean> {
    const result = await tx.teacherApplication.updateMany({
      where: { id, status: { in: [...from] } },
      data,
    });
    return result.count === 1;
  }

  /** True when a different teacher has a live application with this CNIC. */
  async cnicUsedElsewhere(cnicIndex: string, teacherId: string): Promise<boolean> {
    const count = await this.prisma.teacherApplication.count({
      where: { cnicIndex, teacherId: { not: teacherId }, status: { not: 'REJECTED' } },
    });
    return count > 0;
  }

  async ensureChecks(applicationId: string, types: readonly string[], tx: Tx): Promise<void> {
    await tx.verificationCheck.createMany({
      data: types.map((type) => ({
        applicationId,
        type: type as Prisma.VerificationCheckCreateManyInput['type'],
      })),
      skipDuplicates: true,
    });
  }
}
