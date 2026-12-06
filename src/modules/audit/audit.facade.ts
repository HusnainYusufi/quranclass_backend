import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';

export interface AuditEntry {
  /** User ID of whoever acted; null when the system acted. */
  readonly actorId: string | null;
  /** Dotted name, for example "qari.approved". */
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly metadata?: Prisma.InputJsonObject;
}

@Injectable()
export class AuditFacade {
  constructor(private readonly prisma: PrismaService) {}

  /** Pass the caller's transaction so the audit row commits or rolls back with the change. */
  async record(entry: AuditEntry, tx: Tx = this.prisma): Promise<void> {
    await tx.auditLog.create({ data: entry });
  }
}
