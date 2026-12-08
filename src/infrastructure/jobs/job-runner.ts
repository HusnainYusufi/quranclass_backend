import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/nestjs';
import type { Env } from '../../config/env.js';
import { jobDuration, jobInterval, jobLastSuccess, jobRuns } from '../observability/metrics.js';

interface Job {
  readonly name: string;
  readonly everyMs: number;
  readonly run: () => Promise<unknown>;
  timer?: NodeJS.Timeout;
  running: boolean;
}

/**
 * Runs recurring background jobs (sweepers, outbox dispatch, reminders) when
 * RUN_JOBS is true: in the worker process in production, in the API in
 * development. A job never overlaps itself in one process. Jobs must be safe
 * to run in several processes at once: they claim rows with compare-and-set
 * updates or SKIP LOCKED, never by assuming they are alone.
 */
@Injectable()
export class JobRunner implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(JobRunner.name);
  private readonly jobs = new Map<string, Job>();
  private readonly enabled: boolean;
  private started = false;

  constructor(config: ConfigService<Env, true>) {
    this.enabled = config.get('RUN_JOBS', { infer: true });
  }

  register(name: string, everyMs: number, run: () => Promise<unknown>): void {
    if (this.jobs.has(name)) {
      throw new Error(`Duplicate job "${name}"`);
    }
    const job: Job = { name, everyMs, run, running: false };
    this.jobs.set(name, job);
    if (this.enabled) {
      // Lets alerts spot a job that stopped succeeding (docs/ops/observability.md).
      jobInterval.set({ job: name }, everyMs / 1_000);
    }
    if (this.started) {
      this.schedule(job);
    }
  }

  /** Runs a job now and waits for it; used by tests and admin tools. */
  async runNow(name: string): Promise<void> {
    const job = this.jobs.get(name);
    if (!job) {
      throw new Error(`Unknown job "${name}"`);
    }
    await job.run();
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      this.logger.log('Background jobs are disabled in this process (RUN_JOBS=false)');
      return;
    }
    this.started = true;
    // Jobs registered in other modules' bootstrap hooks are scheduled as they register.
    for (const job of this.jobs.values()) {
      this.schedule(job);
    }
    this.logger.log('Background jobs started');
  }

  onApplicationShutdown(): void {
    for (const job of this.jobs.values()) {
      clearInterval(job.timer);
    }
  }

  private schedule(job: Job): void {
    if (!this.enabled || job.timer) {
      return;
    }
    job.timer = setInterval(() => void this.tick(job), job.everyMs);
    job.timer.unref();
  }

  private async tick(job: Job): Promise<void> {
    if (job.running) {
      return;
    }
    job.running = true;
    const stopTimer = jobDuration.startTimer({ job: job.name });
    try {
      await job.run();
      jobRuns.inc({ job: job.name, outcome: 'success' });
      jobLastSuccess.set({ job: job.name }, Date.now() / 1_000);
    } catch (error) {
      jobRuns.inc({ job: job.name, outcome: 'failure' });
      Sentry.captureException(error, { tags: { job: job.name } });
      this.logger.error({ err: error, job: job.name }, 'Job failed');
    } finally {
      stopTimer();
      job.running = false;
    }
  }
}
