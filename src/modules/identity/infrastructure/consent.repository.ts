import { Injectable } from '@nestjs/common';
import type { ConsentRecord, ConsentType } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

export interface NewConsent {
  readonly subjectUserId: string;
  readonly grantedById: string;
  readonly type: ConsentType;
  readonly version: string;
  readonly ipAddress?: string | null;
  readonly userAgent?: string | null;
}

/** A consent record with the names of who it is about and who gave it. */
export type ConsentWithNames = ConsentRecord & {
  subject: { fullName: string };
};

@Injectable()
export class ConsentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async record(consents: readonly NewConsent[], tx: Tx): Promise<void> {
    if (consents.length > 0) {
      await tx.consentRecord.createMany({ data: [...consents] });
    }
  }

  /** Consents about the user or given by the user (a parent for a child), newest first. */
  listInvolving(userId: string, tx: Tx = this.prisma): Promise<ConsentWithNames[]> {
    return tx.consentRecord.findMany({
      where: { OR: [{ subjectUserId: userId }, { grantedById: userId }] },
      include: { subject: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /** Each type's newest record that was not withdrawn, about the user. */
  async activeBySubject(
    userId: string,
    tx: Tx = this.prisma,
  ): Promise<ReadonlyMap<ConsentType, ConsentRecord>> {
    const rows = await tx.consentRecord.findMany({
      where: { subjectUserId: userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    const active = new Map<ConsentType, ConsentRecord>();
    for (const row of rows) {
      if (!active.has(row.type)) {
        active.set(row.type, row);
      }
    }
    return active;
  }

  findById(id: string, tx: Tx = this.prisma): Promise<ConsentRecord | null> {
    return tx.consentRecord.findUnique({ where: { id } });
  }

  /** Withdraws every active record of a type about the user. Returns how many changed. */
  async revokeType(subjectUserId: string, type: ConsentType, at: Date, tx: Tx): Promise<number> {
    const result = await tx.consentRecord.updateMany({
      where: { subjectUserId, type, revokedAt: null },
      data: { revokedAt: at },
    });
    return result.count;
  }
}
