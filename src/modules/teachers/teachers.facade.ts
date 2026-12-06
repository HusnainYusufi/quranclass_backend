import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvalidStateError, NotFoundError } from '../../common/errors/domain-error.js';
import type { Env } from '../../config/env.js';
import type {
  Gender,
  PayoutMethod,
  Specialization,
  TeacherRank,
  TeacherStatus,
} from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';
import { ProfileLinksRegistry } from '../identity/index.js';

export interface TeacherSummary {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly gender: Gender;
  readonly status: TeacherStatus;
  readonly rank: TeacherRank | null;
  readonly timezone: string;
  readonly photoUrl: string | null;
}

export interface BookableTeacher extends TeacherSummary {
  readonly specializations: readonly Specialization[];
  readonly acceptingBookings: boolean;
  readonly offersTrial: boolean;
  readonly hourlyRateMinor: number | null;
  readonly monthlyRateMinor: number | null;
  readonly currency: string;
}

export interface PayoutAccountSummary {
  readonly id: string;
  readonly method: PayoutMethod;
  readonly accountTitle: string;
  readonly accountLast4: string;
  readonly bankName: string | null;
  readonly isDefault: boolean;
}

/** The teachers module's API for other modules. */
@Injectable()
export class TeachersFacade implements OnModuleInit {
  private readonly apiPublicUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
    private readonly profileLinks: ProfileLinksRegistry,
  ) {
    this.apiPublicUrl = config.get('API_PUBLIC_URL', { infer: true });
  }

  onModuleInit(): void {
    this.profileLinks.register('teachers', async (userId) => {
      const teacher = await this.prisma.teacherProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      return { teacherProfileId: teacher?.id ?? null };
    });
  }

  /** Any Ustad profile by ID, or null. */
  async findSummary(teacherId: string): Promise<TeacherSummary | null> {
    const teacher = await this.prisma.teacherProfile.findUnique({ where: { id: teacherId } });
    return teacher ? this.toSummary(teacher) : null;
  }

  /** The Ustad profile of a user, or null. */
  async findByUserId(userId: string): Promise<TeacherSummary | null> {
    const teacher = await this.prisma.teacherProfile.findUnique({ where: { userId } });
    return teacher ? this.toSummary(teacher) : null;
  }

  async findSummaries(teacherIds: readonly string[]): Promise<ReadonlyMap<string, TeacherSummary>> {
    const rows = await this.prisma.teacherProfile.findMany({
      where: { id: { in: [...new Set(teacherIds)] } },
    });
    return new Map(rows.map((row) => [row.id, this.toSummary(row)]));
  }

  /**
   * An ACTIVE Ustad with rates. With `forNewRequest`, also requires that they
   * accept new bookings (PRD §7: pausing keeps confirmed classes).
   */
  async getBookable(teacherId: string, forNewRequest: boolean, tx?: Tx): Promise<BookableTeacher> {
    const teacher = await (tx ?? this.prisma).teacherProfile.findUnique({
      where: { id: teacherId },
    });
    if (!teacher || teacher.status !== 'ACTIVE') {
      throw new NotFoundError('teacher-not-found', 'This Ustad is not available.');
    }
    if (forNewRequest && !teacher.acceptingBookings) {
      throw new InvalidStateError(
        'teacher-not-accepting',
        'This Ustad is not accepting new bookings right now.',
      );
    }
    return {
      ...this.toSummary(teacher),
      specializations: teacher.specializations,
      acceptingBookings: teacher.acceptingBookings,
      offersTrial: teacher.offersTrial,
      hourlyRateMinor: teacher.hourlyRateMinor,
      monthlyRateMinor: teacher.monthlyRateMinor,
      currency: teacher.currency,
    };
  }

  async getPayoutAccount(
    teacherId: string,
    accountId: string,
  ): Promise<PayoutAccountSummary | null> {
    const account = await this.prisma.payoutAccount.findFirst({
      where: { id: accountId, teacherId },
    });
    return account ? toPayoutAccount(account) : null;
  }

  async listPayoutAccounts(teacherId: string): Promise<PayoutAccountSummary[]> {
    const accounts = await this.prisma.payoutAccount.findMany({
      where: { teacherId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return accounts.map(toPayoutAccount);
  }

  /** Read model: one more completed class (PRD §7 profile stats). */
  async recordCompletedClass(tx: Tx, teacherId: string): Promise<void> {
    await tx.teacherProfile.update({
      where: { id: teacherId },
      data: { completedClasses: { increment: 1 } },
    });
  }

  /** Read model: active student count. */
  async setActiveStudents(tx: Tx, teacherId: string, count: number): Promise<void> {
    await tx.teacherProfile.update({
      where: { id: teacherId },
      data: { activeStudents: Math.max(0, count) },
    });
  }

  /** Read model: rating totals change by these amounts (a review added, hidden or restored). */
  async applyRating(
    tx: Tx,
    teacherId: string,
    sumDelta: number,
    countDelta: number,
  ): Promise<void> {
    await tx.teacherProfile.update({
      where: { id: teacherId },
      data: { ratingSum: { increment: sumDelta }, ratingCount: { increment: countDelta } },
    });
  }

  private toSummary(teacher: {
    id: string;
    userId: string;
    displayName: string;
    gender: Gender;
    status: TeacherStatus;
    rank: TeacherRank | null;
    timezone: string;
    photoFileId: string | null;
  }): TeacherSummary {
    return {
      id: teacher.id,
      userId: teacher.userId,
      displayName: teacher.displayName,
      gender: teacher.gender,
      status: teacher.status,
      rank: teacher.rank,
      timezone: teacher.timezone,
      photoUrl: teacher.photoFileId
        ? `${this.apiPublicUrl}/api/v1/teachers/${teacher.id}/photo`
        : null,
    };
  }
}

function toPayoutAccount(account: {
  id: string;
  method: PayoutMethod;
  accountTitle: string;
  accountLast4: string;
  bankName: string | null;
  isDefault: boolean;
}): PayoutAccountSummary {
  return {
    id: account.id,
    method: account.method,
    accountTitle: account.accountTitle,
    accountLast4: account.accountLast4,
    bankName: account.bankName,
    isDefault: account.isDefault,
  };
}
