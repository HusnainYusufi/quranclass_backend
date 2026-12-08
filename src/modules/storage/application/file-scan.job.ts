import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  SecurityEvents,
  SecurityEventType,
} from '../../../infrastructure/security/security-events.js';
import {
  SCAN_AFTER_SECONDS,
  hashedSource,
  sameUpload,
  scanBackoffSeconds,
  SCAN_BATCH_SIZE,
  SCAN_LEASE_SECONDS,
} from '../domain/scan-policy.js';
import {
  ClamdError,
  type ClamdOptions,
  ping,
  type ScanVerdict,
  scanStream,
} from '../infrastructure/clamd-client.js';
import { ObjectStorage } from '../infrastructure/object-storage.js';

interface ClaimedFile {
  id: string;
  key: string;
  purpose: string;
  original_name: string | null;
  uploaded_by_id: string | null;
  scan_attempts: number;
  /** Recorded when the upload was completed. */
  checksum_sha256: string | null;
}

/** Attempts after which a failing scan is reported as a security event. */
const REPORT_AFTER_ATTEMPTS = 3;

/** Stored as the scan result when the object changed after the upload was completed. */
export const CHECKSUM_MISMATCH = 'checksum-mismatch: the file changed after upload';

/**
 * Scans uploads with ClamAV (PRD §28, AC-39). Files stay PENDING_SCAN, and
 * unusable, until clamd says OK; infected objects are deleted and reported.
 * Safe in several workers: files are leased with SKIP LOCKED. Registered only
 * when FILE_SCAN_MODE=clamav ("skip" marks files clean at upload, dev only).
 */
@Injectable()
export class FileScanJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(FileScanJob.name);
  private readonly enabled: boolean;
  private readonly clamd: ClamdOptions;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    private readonly jobs: JobRunner,
    private readonly events: EventBus,
    private readonly security: SecurityEvents,
    config: ConfigService<Env, true>,
  ) {
    this.enabled = config.get('FILE_SCAN_MODE', { infer: true }) === 'clamav';
    this.clamd = {
      host: config.get('CLAMAV_HOST', { infer: true }),
      port: config.get('CLAMAV_PORT', { infer: true }),
      timeoutMs: config.get('CLAMAV_TIMEOUT_MS', { infer: true }),
    };
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.jobs.register('storage.scan-uploads', 5_000, () => this.scanBatch());
    void ping(this.clamd).then((ok) => {
      if (!ok) {
        this.logger.warn(
          { host: this.clamd.host, port: this.clamd.port },
          'clamd is not reachable; uploads stay pending until it is',
        );
      }
    });
  }

  /** Scans one batch of pending uploads. Returns how many were attempted. */
  async scanBatch(): Promise<number> {
    const claimed = await this.prisma.$queryRaw<ClaimedFile[]>`
      UPDATE file_objects
      SET scan_attempts = scan_attempts + 1,
          scan_lease_until = now() + make_interval(secs => ${SCAN_LEASE_SECONDS}),
          updated_at = now()
      WHERE id IN (
        SELECT id FROM file_objects
        WHERE status = 'PENDING_SCAN'
          AND (scan_lease_until IS NULL OR scan_lease_until <= now())
          AND created_at <= now() - make_interval(secs => ${SCAN_AFTER_SECONDS})
        ORDER BY uploaded_at NULLS FIRST
        LIMIT ${SCAN_BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, key, purpose::text AS purpose, original_name, uploaded_by_id, scan_attempts,
                checksum_sha256`;
    for (const file of claimed) {
      await this.scanOne(file);
    }
    return claimed.length;
  }

  private async scanOne(file: ClaimedFile): Promise<void> {
    let verdict: ScanVerdict;
    let scanned: string | null;
    try {
      const source = hashedSource(await this.storage.openStream(file.key));
      verdict = await scanStream(this.clamd, source);
      scanned = source.sha256();
    } catch (error) {
      await this.failed(file, error);
      return;
    }
    if (verdict.status === 'clean' && !sameUpload(file.checksum_sha256, scanned)) {
      // The presigned PUT was replayed after completion: these are not the
      // bytes whose size and type were checked. Quarantine like malware.
      this.logger.warn({ fileId: file.id }, 'An upload changed after it was completed');
      await this.infected(file, CHECKSUM_MISMATCH);
      return;
    }
    if (verdict.status === 'clean') {
      await this.prisma.fileObject.updateMany({
        where: { id: file.id, status: 'PENDING_SCAN' },
        data: { status: 'CLEAN', scannedAt: new Date(), scanLeaseUntil: null, scanResult: 'OK' },
      });
      return;
    }
    await this.infected(file, verdict.signature);
  }

  private async infected(file: ClaimedFile, signature: string): Promise<void> {
    this.logger.warn({ fileId: file.id, signature }, 'Malware found in an upload');
    const marked = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.fileObject.updateMany({
        where: { id: file.id, status: 'PENDING_SCAN' },
        data: {
          status: 'INFECTED',
          scannedAt: new Date(),
          scanLeaseUntil: null,
          scanResult: signature.slice(0, 200),
        },
      });
      if (updated.count === 0) {
        return false;
      }
      await this.security.recordIn(tx, {
        type: SecurityEventType.FileInfected,
        userId: file.uploaded_by_id,
        metadata: { fileId: file.id, purpose: file.purpose, signature },
      });
      await this.events.publish(tx, 'file.infected', {
        fileId: file.id,
        purpose: file.purpose,
        fileName: file.original_name,
        uploadedById: file.uploaded_by_id,
        signature,
      });
      return true;
    });
    if (marked) {
      // Quarantine by deletion: the bytes are never served again (only CLEAN files are).
      await this.storage.delete(file.key).catch((error: unknown) => {
        this.logger.error({ err: error, fileId: file.id }, 'Could not delete an infected object');
      });
    }
  }

  private async failed(file: ClaimedFile, error: unknown): Promise<void> {
    const sizeLimit = error instanceof ClamdError && error.sizeLimit;
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(
      { err: error, fileId: file.id, attempts: file.scan_attempts },
      'Could not scan an upload; it stays pending',
    );
    await this.prisma.fileObject.update({
      where: { id: file.id },
      data: {
        scanLeaseUntil: new Date(Date.now() + scanBackoffSeconds(file.scan_attempts) * 1_000),
      },
    });
    if (sizeLimit || file.scan_attempts === REPORT_AFTER_ATTEMPTS) {
      await this.security.record({
        type: SecurityEventType.FileScanFailed,
        userId: file.uploaded_by_id,
        metadata: {
          fileId: file.id,
          purpose: file.purpose,
          attempts: file.scan_attempts,
          reason: sizeLimit ? 'size-limit' : message.slice(0, 300),
        },
      });
    }
  }
}
