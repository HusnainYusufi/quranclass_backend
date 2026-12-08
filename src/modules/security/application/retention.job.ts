import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  SecurityEvents,
  SecurityEventType,
} from '../../../infrastructure/security/security-events.js';
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';

const DAY_MS = 24 * 60 * 60_000;
/** Files removed per run, so one run never holds the job for long. */
const FILE_BATCH = 200;

/** What one run removed, per policy. */
export interface RetentionResult {
  readonly phoneCodes: number;
  readonly deliveryContents: number;
  readonly securityEvents: number;
  readonly applicantDocuments: number;
}

/**
 * Applies the retention settings (PRD §28 child safety and data protection,
 * §40). Every period defaults to 0, which keeps data forever: how long to keep
 * personal data is a business and legal decision still to be made (see
 * docs/PRD-ALIGNMENT.md). Runs daily; each run records what it removed.
 *
 * Not covered yet (needs a decision and a deactivation date on accounts):
 * anonymising closed accounts and children who have left.
 */
@Injectable()
export class RetentionJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(RetentionJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly settings: SettingsFacade,
    private readonly storage: StorageFacade,
    private readonly security: SecurityEvents,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('security.retention', DAY_MS, () => this.run());
  }

  async run(): Promise<RetentionResult> {
    const [phoneDays, deliveryDays, securityDays, documentDays] = await Promise.all([
      this.settings.get('retention.phoneCodesDays'),
      this.settings.get('retention.deliveryContentDays'),
      this.settings.get('retention.securityEventsDays'),
      this.settings.get('retention.rejectedApplicantDocumentsDays'),
    ]);
    const result: RetentionResult = {
      phoneCodes: phoneDays > 0 ? await this.phoneCodes(phoneDays) : 0,
      deliveryContents: deliveryDays > 0 ? await this.deliveryContents(deliveryDays) : 0,
      securityEvents: securityDays > 0 ? await this.securityEvents(securityDays) : 0,
      applicantDocuments: documentDays > 0 ? await this.applicantDocuments(documentDays) : 0,
    };
    if (Object.values(result).some((count) => count > 0)) {
      this.logger.log({ ...result }, 'Retention applied');
      await this.security.record({
        type: SecurityEventType.RetentionApplied,
        metadata: { ...result },
      });
    }
    return result;
  }

  private cutoff(days: number): Date {
    return new Date(Date.now() - days * DAY_MS);
  }

  private async phoneCodes(days: number): Promise<number> {
    const { count } = await this.prisma.phoneVerification.deleteMany({
      where: { createdAt: { lt: this.cutoff(days) } },
    });
    return count;
  }

  /** Message text (titles, bodies, links) leaves the log; status and timing stay for reporting. */
  private async deliveryContents(days: number): Promise<number> {
    return this.prisma.$executeRaw`
      UPDATE delivery_logs SET payload = NULL, updated_at = now()
      WHERE payload IS NOT NULL AND status <> 'QUEUED' AND created_at < ${this.cutoff(days)}`;
  }

  /** Audit-chain checks stay: the next check compares against the last one. */
  private async securityEvents(days: number): Promise<number> {
    const { count } = await this.prisma.securityEvent.deleteMany({
      where: {
        createdAt: { lt: this.cutoff(days) },
        type: {
          notIn: [SecurityEventType.AuditChainVerified, SecurityEventType.AuditChainBroken],
        },
      },
    });
    return count;
  }

  /**
   * Identity and qualification files of applicants whose latest application
   * was rejected more than `days` ago (and who never became Ustads). The
   * document rows stay, with their files marked deleted.
   */
  private async applicantDocuments(days: number): Promise<number> {
    const files = await this.prisma.$queryRaw<{ file_id: string }[]>`
      SELECT d.file_id::text AS file_id
      FROM teacher_documents d
      JOIN file_objects f ON f.id = d.file_id AND f.status <> 'DELETED'
      JOIN teacher_profiles t ON t.id = d.teacher_id
      WHERE t.status = 'APPLICANT'
        AND EXISTS (
          SELECT 1 FROM teacher_applications a
          WHERE a.teacher_id = d.teacher_id AND a.status = 'REJECTED'
            AND a.decided_at < ${this.cutoff(days)}
        )
        AND NOT EXISTS (
          SELECT 1 FROM teacher_applications a
          WHERE a.teacher_id = d.teacher_id AND a.status <> 'REJECTED'
        )
      LIMIT ${FILE_BATCH}`;
    let removed = 0;
    for (const { file_id: fileId } of files) {
      if (await this.storage.purge(fileId)) {
        removed += 1;
      }
    }
    return removed;
  }
}
