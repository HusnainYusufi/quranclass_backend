import { Injectable } from '@nestjs/common';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { SecurityEventType } from '../../../infrastructure/security/security-events.js';
import { type AuditChainCheck, AuditChainService } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import type {
  AuditIntegrity,
  SecurityEventQuery,
  SecurityEventView,
  SecuritySummary,
} from '../security.contracts.js';

const DAY_MS = 24 * 60 * 60_000;

/** Security events and audit-chain status for staff with audit.read (PRD §28). */
@Injectable()
export class SecurityEventQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
    private readonly chain: AuditChainService,
  ) {}

  async list(query: SecurityEventQuery): Promise<Page<SecurityEventView>> {
    const where: Prisma.SecurityEventWhereInput = {
      ...(query.type ? { type: query.type } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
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
    const rows = await this.prisma.securityEvent.findMany({
      where,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const userIds = [...new Set(page.items.flatMap((row) => (row.userId ? [row.userId] : [])))];
    const contacts = await this.identity.findContacts(userIds);
    return {
      items: page.items.map((row) => {
        const contact = row.userId ? contacts.get(row.userId) : undefined;
        return {
          id: row.id,
          type: row.type,
          userId: row.userId,
          userName: contact?.fullName ?? null,
          userEmail: contact?.email ?? null,
          ipAddress: row.ipAddress,
          metadata: toMetadata(row.metadata),
          createdAt: row.createdAt.toISOString(),
        };
      }),
      nextCursor: page.nextCursor,
    };
  }

  async summary(): Promise<SecuritySummary> {
    const since = new Date(Date.now() - DAY_MS);
    const grouped = await this.prisma.securityEvent.groupBy({
      by: ['type'],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    });
    const counts = Object.fromEntries(grouped.map((group) => [group.type, group._count._all]));
    return {
      since: since.toISOString(),
      counts,
      alerts: counts[SecurityEventType.AlertRaised] ?? 0,
    };
  }

  async integrity(): Promise<AuditIntegrity> {
    return { lastCheck: toCheckView(await this.chain.latest()) };
  }

  async verifyNow(): Promise<AuditIntegrity> {
    return { lastCheck: toCheckView(await this.chain.verify()) };
  }
}

function toCheckView(check: AuditChainCheck | null): AuditIntegrity['lastCheck'] {
  return check ? { ...check, checkedAt: check.checkedAt.toISOString() } : null;
}

function toMetadata(value: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (value === null) {
    return null;
  }
  return typeof value === 'object' && !Array.isArray(value) ? value : { value };
}
