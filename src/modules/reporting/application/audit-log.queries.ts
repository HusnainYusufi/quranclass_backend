import { Injectable } from '@nestjs/common';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade } from '../../identity/index.js';
import type { AuditLogQuery, AuditLogView } from '../reporting.contracts.js';

/**
 * The audit trail for staff with audit.read (PRD §28). Read-only, under the
 * same cross-module exception as the reports; the audit module only writes.
 */
@Injectable()
export class AuditLogQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
  ) {}

  async list(query: AuditLogQuery): Promise<Page<AuditLogView>> {
    const where: Prisma.AuditLogWhereInput = {
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.action
        ? { action: query.action.endsWith('.') ? { startsWith: query.action } : query.action }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lt: new Date(query.to) } : {}),
            },
          }
        : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    };
    const rows = await this.prisma.auditLog.findMany({
      where,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const actorIds = [...new Set(page.items.flatMap((row) => (row.actorId ? [row.actorId] : [])))];
    const actors = await this.identity.findContacts(actorIds);
    return {
      items: page.items.map((row) => ({
        id: row.id,
        actorId: row.actorId,
        actorName: row.actorId ? (actors.get(row.actorId)?.fullName ?? null) : null,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        metadata: toMetadata(row.metadata),
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        createdAt: row.createdAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
    };
  }
}

function toMetadata(value: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (value === null) {
    return null;
  }
  return typeof value === 'object' && !Array.isArray(value) ? value : { value };
}
