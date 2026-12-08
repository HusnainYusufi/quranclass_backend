import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  SecurityEvents,
  SecurityEventType,
} from '../../../infrastructure/security/security-events.js';

const EXTEND_BATCH = 5_000;
/** Audit rows older than this should be linked; more than a few means the job is not running. */
const UNLINKED_GRACE = '1 hour';

/** Result of one full check of the audit hash chain. */
export interface AuditChainCheck {
  readonly ok: boolean;
  readonly checkedAt: Date;
  /** Links walked. */
  readonly rows: number;
  /** Hash of the last good link. */
  readonly headHash: string;
  /** First link that failed, with the reason; null when the chain is intact. */
  readonly firstBadSeq: number | null;
  readonly reason:
    | 'prev-hash-mismatch'
    | 'audit-row-missing'
    | 'row-altered'
    | 'chain-truncated'
    | 'unlinked-rows'
    | null;
  /** Audit rows older than an hour that are not linked yet. */
  readonly unlinkedRows: number;
}

interface VerifyRow {
  rows_checked: bigint;
  first_bad_seq: bigint | null;
  reason: string | null;
  head_hash: string;
}

/**
 * Tamper evidence for the audit trail (PRD §28, ARCHITECTURE §9). Links new
 * audit rows into a SHA-256 hash chain every minute and walks the whole chain
 * every six hours. The hashing lives in SQL (migration
 * 20261208010000_platform_security_hardening), so linking and checking can
 * never disagree about the row format. Results are security events; a broken
 * chain raises a staff alert through the security module.
 */
@Injectable()
export class AuditChainService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuditChainService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly security: SecurityEvents,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('audit.chain-extend', 60_000, () => this.extend());
    this.jobs.register('audit.chain-verify', 6 * 60 * 60_000, () => this.verify());
  }

  /** Links pending audit rows. Returns how many were linked. */
  async extend(): Promise<number> {
    let total = 0;
    for (;;) {
      const [result] = await this.prisma.$queryRaw<{ linked: number }[]>`
        SELECT audit_chain_extend(${EXTEND_BATCH}::integer) AS linked`;
      const linked = Number(result?.linked ?? 0);
      total += linked;
      if (linked < EXTEND_BATCH) {
        return total;
      }
    }
  }

  /** Walks the whole chain and records the outcome as a security event. */
  async verify(): Promise<AuditChainCheck> {
    await this.extend();
    const [[walk], [unlinked], previous] = await Promise.all([
      this.prisma.$queryRaw<VerifyRow[]>`SELECT * FROM audit_chain_verify()`,
      this.prisma.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS count FROM audit_logs a
        WHERE a.created_at < now() - ${UNLINKED_GRACE}::interval
          AND NOT EXISTS (SELECT 1 FROM audit_chain c WHERE c.audit_log_id = a.id)`,
      this.latest(),
    ]);
    const rows = Number(walk?.rows_checked ?? 0);
    const unlinkedRows = Number(unlinked?.count ?? 0);
    let reason = (walk?.reason ?? null) as AuditChainCheck['reason'];
    let firstBadSeq = walk?.first_bad_seq === null || !walk ? null : Number(walk.first_bad_seq);
    if (!reason && previous?.ok && rows < previous.rows) {
      // Links only ever grow; fewer than last time means links were removed from the end.
      reason = 'chain-truncated';
      firstBadSeq = rows + 1;
    }
    if (!reason && unlinkedRows > 0) {
      reason = 'unlinked-rows';
    }
    const check: AuditChainCheck = {
      ok: reason === null,
      checkedAt: new Date(),
      rows,
      headHash: walk?.head_hash ?? '',
      firstBadSeq,
      reason,
      unlinkedRows,
    };
    await this.security.record({
      type: check.ok ? SecurityEventType.AuditChainVerified : SecurityEventType.AuditChainBroken,
      metadata: {
        ok: check.ok,
        rows: check.rows,
        headHash: check.headHash,
        firstBadSeq: check.firstBadSeq,
        reason: check.reason,
        unlinkedRows: check.unlinkedRows,
      },
    });
    if (!check.ok) {
      this.logger.error({ ...check }, 'Audit hash chain check failed');
    }
    return check;
  }

  /** The most recent check, or null if the chain was never checked. */
  async latest(): Promise<AuditChainCheck | null> {
    const event = await this.prisma.securityEvent.findFirst({
      where: {
        type: { in: [SecurityEventType.AuditChainVerified, SecurityEventType.AuditChainBroken] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!event) {
      return null;
    }
    const data = (event.metadata ?? {}) as Partial<Record<string, unknown>>;
    return {
      ok: data['ok'] === true,
      checkedAt: event.createdAt,
      rows: Number(data['rows'] ?? 0),
      headHash: typeof data['headHash'] === 'string' ? data['headHash'] : '',
      firstBadSeq: typeof data['firstBadSeq'] === 'number' ? data['firstBadSeq'] : null,
      reason: (typeof data['reason'] === 'string'
        ? data['reason']
        : null) as AuditChainCheck['reason'],
      unlinkedRows: Number(data['unlinkedRows'] ?? 0),
    };
  }
}
