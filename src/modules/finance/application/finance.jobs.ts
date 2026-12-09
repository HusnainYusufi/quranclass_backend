import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { EarningsService } from './earnings.service.js';
import { PaymentsUseCases } from './payments.use-cases.js';

const FIVE_MINUTES = 5 * 60 * 1000;

/** Finance sweepers. Each step is a guarded UPDATE, safe in several processes. */
@Injectable()
export class FinanceJobs implements OnApplicationBootstrap {
  private readonly logger = new Logger(FinanceJobs.name);

  constructor(
    private readonly jobs: JobRunner,
    private readonly earnings: EarningsService,
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsUseCases,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('finance.release-earnings', FIVE_MINUTES, () => this.earnings.releaseDue());
    this.jobs.register('finance.mark-overdue', FIVE_MINUTES, () => this.markOverdue());
    this.jobs.register('finance.verification-sla', FIVE_MINUTES, () =>
      this.payments.escalateOverdue(),
    );
  }

  /** UNPAID invoices past their due time become OVERDUE (PRD §9). */
  async markOverdue(): Promise<number> {
    const { count } = await this.prisma.invoice.updateMany({
      where: { status: 'UNPAID', dueAt: { lt: new Date() } },
      data: { status: 'OVERDUE' },
    });
    if (count > 0) {
      this.logger.log({ count }, 'Marked invoices overdue');
    }
    return count;
  }
}
