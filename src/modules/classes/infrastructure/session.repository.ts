import { Injectable } from '@nestjs/common';
import type { ClassSession, Prisma, SessionStatus } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

@Injectable()
export class SessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string, tx: Tx = this.prisma): Promise<ClassSession | null> {
    return tx.classSession.findUnique({ where: { id } });
  }

  /** Compare-and-set: updates only while the session is in one of `from`. */
  async updateIfStatus(
    id: string,
    from: readonly SessionStatus[],
    data: Prisma.ClassSessionUncheckedUpdateManyInput,
    tx: Tx = this.prisma,
  ): Promise<boolean> {
    const result = await tx.classSession.updateMany({
      where: { id, status: { in: [...from] } },
      data,
    });
    return result.count === 1;
  }

  /** Locks the row for the rest of the transaction, so webhook updates apply one at a time. */
  async lock(id: string, tx: Tx): Promise<ClassSession | null> {
    await tx.$queryRaw`SELECT id FROM class_sessions WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.classSession.findUnique({ where: { id } });
  }
}
