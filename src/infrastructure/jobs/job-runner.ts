import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';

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
    try {
      await job.run();
    } catch (error) {
      this.logger.error({ err: error, job: job.name }, 'Job failed');
    } finally {
      job.running = false;
    }
  }
}
