import type { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

/**
 * Prometheus metrics for the API and the worker (docs/ops/observability.md).
 * One registry per process: the API serves it at GET /metrics, the worker on
 * METRICS_PORT. Label values stay bounded: routes are the matched pattern,
 * never the raw URL, and unknown methods collapse to OTHER.
 */
export const metricsRegistry = new Registry();
collectDefaultMetrics({ register: metricsRegistry });

const registers = [metricsRegistry];

export const httpRequests = new Counter({
  name: 'http_requests_total',
  help: 'HTTP requests handled, by method, matched route and status code.',
  labelNames: ['method', 'route', 'status'] as const,
  registers,
});

export const httpDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration, by method, matched route and status code.',
  labelNames: ['method', 'route', 'status'] as const,
  // PRD §29: API P95 within 500 ms; the buckets around it are the finest.
  buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 10],
  registers,
});

export const jobRuns = new Counter({
  name: 'quranclass_job_runs_total',
  help: 'Background job runs, by job and outcome (success or failure).',
  labelNames: ['job', 'outcome'] as const,
  registers,
});

export const jobDuration = new Histogram({
  name: 'quranclass_job_duration_seconds',
  help: 'Background job run duration, by job.',
  labelNames: ['job'] as const,
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 5, 15, 60, 300],
  registers,
});

export const jobLastSuccess = new Gauge({
  name: 'quranclass_job_last_success_timestamp_seconds',
  help: 'Unix time of the last successful run of each background job in this process.',
  labelNames: ['job'] as const,
  registers,
});

export const jobInterval = new Gauge({
  name: 'quranclass_job_interval_seconds',
  help: 'How often each background job is scheduled in this process.',
  labelNames: ['job'] as const,
  registers,
});

export const outboxHandlerFailures = new Counter({
  name: 'quranclass_outbox_handler_failures_total',
  help: 'Outbox event handler failures, by event type. Each failure is retried with backoff.',
  labelNames: ['type'] as const,
  registers,
});

const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

/** The matched route pattern, e.g. /api/v1/teachers/:id; "unmatched" for 404s and early failures. */
export function routeLabel(
  request: Pick<Request, 'baseUrl'> & { route?: { path?: unknown } },
): string {
  const path = request.route?.path;
  return typeof path === 'string' ? `${request.baseUrl ?? ''}${path}` : 'unmatched';
}

/** Records request count and latency once the response is sent. */
export function httpMetricsMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (request.path === '/metrics' || request.path.startsWith('/health')) {
    next();
    return;
  }
  const stopTimer = httpDuration.startTimer();
  response.on('finish', () => {
    const labels = {
      method: METHODS.has(request.method) ? request.method : 'OTHER',
      route: routeLabel(request),
      status: String(response.statusCode),
    };
    stopTimer(labels);
    httpRequests.inc(labels);
  });
  next();
}

/** Minimal Prisma surface the outbox gauges need; keeps this file free of module imports. */
export interface OutboxStatsSource {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
}

interface OutboxStats {
  pending: number;
  failed: number;
  oldestPendingSeconds: number;
}

/**
 * Outbox backlog gauges, read from the database at scrape time, so they are
 * right in whichever process is scraped. "failed" counts events that gave up
 * after the maximum attempts and need a person (ARCHITECTURE §4.4).
 */
export function registerOutboxMetrics(prisma: OutboxStatsSource): void {
  if (metricsRegistry.getSingleMetric('quranclass_outbox_events')) {
    return;
  }
  let cached: { at: number; stats: Promise<OutboxStats | null> } | null = null;
  const stats = (): Promise<OutboxStats | null> => {
    const now = Date.now();
    if (!cached || now - cached.at > 1_000) {
      cached = {
        at: now,
        stats: prisma.$queryRaw<{ pending: number; failed: number; oldest: number }[]>`
            SELECT count(*) FILTER (WHERE attempts < 10)::int AS pending,
                   count(*) FILTER (WHERE attempts >= 10)::int AS failed,
                   COALESCE(EXTRACT(EPOCH FROM now() - min(created_at) FILTER (WHERE attempts < 10)), 0)::float8 AS oldest
            FROM outbox_events WHERE processed_at IS NULL`
          .then((rows) => {
            const row = rows[0];
            return row
              ? { pending: row.pending, failed: row.failed, oldestPendingSeconds: row.oldest }
              : null;
          })
          .catch(() => null),
      };
    }
    return cached.stats;
  };

  new Gauge({
    name: 'quranclass_outbox_events',
    help: 'Unprocessed outbox events: pending (will be retried) or failed (gave up).',
    labelNames: ['state'] as const,
    registers,
    async collect() {
      const current = await stats();
      if (current) {
        this.set({ state: 'pending' }, current.pending);
        this.set({ state: 'failed' }, current.failed);
      }
    },
  });
  new Gauge({
    name: 'quranclass_outbox_oldest_pending_age_seconds',
    help: 'Age of the oldest pending outbox event; grows when the worker is down or stuck.',
    registers,
    async collect() {
      const current = await stats();
      if (current) {
        this.set(current.oldestPendingSeconds);
      }
    },
  });
}

/**
 * Who may read metrics: with METRICS_TOKEN set, a matching
 * `Authorization: Bearer` header; without it, anyone outside production
 * (Nginx also refuses /metrics from the internet).
 */
export function metricsAllowed(
  request: Pick<IncomingMessage, 'headers'>,
  token: string | undefined,
  production: boolean,
): boolean {
  if (!token) {
    return !production;
  }
  const header = request.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return false;
  }
  const given = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Express middleware mounted at /metrics: GET returns the registry; anything
 * else, or anyone not allowed, gets 404 so the endpoint stays hidden.
 */
export function metricsHandler(token: string | undefined, production: boolean) {
  return (request: Request, response: Response): void => {
    if (request.method !== 'GET' || !metricsAllowed(request, token, production)) {
      response.status(404).end();
      return;
    }
    metricsRegistry
      .metrics()
      .then((body) => {
        response.setHeader('Content-Type', metricsRegistry.contentType);
        response.setHeader('Cache-Control', 'no-store');
        response.end(body);
      })
      .catch(() => response.status(500).end());
  };
}
