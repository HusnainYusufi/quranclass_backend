import { Injectable } from '@nestjs/common';
import type { Prisma, ProposalStatus, RateProposal } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

const withTeacher = {
  teacher: {
    select: {
      displayName: true,
      status: true,
      hourlyRateMinor: true,
      monthlyRateMinor: true,
      currency: true,
    },
  },
} satisfies Prisma.RateProposalInclude;

export type RateProposalWithTeacher = Prisma.RateProposalGetPayload<{
  include: typeof withTeacher;
}>;

/** Rate proposals, newest first (UUID v7 ids sort by creation time). */
@Injectable()
export class RateProposalRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string, tx: Tx = this.prisma): Promise<RateProposal | null> {
    return tx.rateProposal.findUnique({ where: { id } });
  }

  findWithTeacher(id: string): Promise<RateProposalWithTeacher | null> {
    return this.prisma.rateProposal.findUnique({ where: { id }, include: withTeacher });
  }

  findPending(teacherId: string, tx: Tx = this.prisma): Promise<RateProposal | null> {
    return tx.rateProposal.findFirst({ where: { teacherId, status: 'PENDING' } });
  }

  list(
    where: Prisma.RateProposalWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<RateProposalWithTeacher[]> {
    return this.prisma.rateProposal.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      include: withTeacher,
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }

  /** Compare-and-set on PENDING. @returns false when it was decided first. */
  async decideIfPending(
    id: string,
    data: {
      status: ProposalStatus;
      decidedById: string | null;
      decidedAt: Date;
      decisionNote: string | null;
    },
    tx: Tx,
  ): Promise<boolean> {
    const result = await tx.rateProposal.updateMany({
      where: { id, status: 'PENDING' },
      data,
    });
    return result.count === 1;
  }
}
