import { EventEmitter } from 'node:events';
import type { NextFunction, Request, Response } from 'express';
import {
  httpMetricsMiddleware,
  metricsAllowed,
  metricsRegistry,
  registerOutboxMetrics,
  routeLabel,
} from './metrics.js';

const TOKEN = 'x'.repeat(40);

describe('routeLabel', () => {
  it('uses the matched pattern, never the raw URL', () => {
    expect(routeLabel({ baseUrl: '', route: { path: '/api/v1/teachers/:id' } })).toBe(
      '/api/v1/teachers/:id',
    );
  });

  it('collapses unmatched requests into one label', () => {
    expect(routeLabel({ baseUrl: '' })).toBe('unmatched');
  });
});

describe('metricsAllowed', () => {
  const withAuth = (authorization?: string) => ({ headers: { authorization } });

  it('requires the bearer token when one is configured', () => {
    expect(metricsAllowed(withAuth(`Bearer ${TOKEN}`), TOKEN, true)).toBe(true);
    expect(metricsAllowed(withAuth('Bearer wrong'), TOKEN, true)).toBe(false);
    expect(metricsAllowed(withAuth(), TOKEN, false)).toBe(false);
  });

  it('is open outside production and closed in production without a token', () => {
    expect(metricsAllowed(withAuth(), undefined, false)).toBe(true);
    expect(metricsAllowed(withAuth(), undefined, true)).toBe(false);
  });
});

describe('httpMetricsMiddleware', () => {
  it('counts a finished request under its route and status', async () => {
    const response = Object.assign(new EventEmitter(), { statusCode: 403 });
    const request = {
      path: '/api/v1/teachers/abc',
      method: 'GET',
      baseUrl: '',
      route: { path: '/api/v1/teachers/:id' },
    };
    const next = vi.fn();

    httpMetricsMiddleware(
      request as unknown as Request,
      response as unknown as Response,
      next as unknown as NextFunction,
    );
    response.emit('finish');

    expect(next).toHaveBeenCalledOnce();
    const text = await metricsRegistry.metrics();
    expect(text).toContain(
      'http_requests_total{method="GET",route="/api/v1/teachers/:id",status="403"} 1',
    );
  });

  it('skips health checks and the metrics endpoint itself', async () => {
    const response = Object.assign(new EventEmitter(), { statusCode: 200 });
    const next = vi.fn();
    httpMetricsMiddleware(
      { path: '/health/ready', method: 'GET', baseUrl: '' } as unknown as Request,
      response as unknown as Response,
      next as unknown as NextFunction,
    );
    response.emit('finish');

    expect(next).toHaveBeenCalledOnce();
    expect(await metricsRegistry.metrics()).not.toContain('route="unmatched"');
  });
});

describe('registerOutboxMetrics', () => {
  it('reports the outbox backlog read at scrape time', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ pending: 3, failed: 1, oldest: 42.5 }]);
    registerOutboxMetrics({ $queryRaw: queryRaw } as never);

    const text = await metricsRegistry.metrics();
    expect(text).toContain('quranclass_outbox_events{state="pending"} 3');
    expect(text).toContain('quranclass_outbox_events{state="failed"} 1');
    expect(text).toContain('quranclass_outbox_oldest_pending_age_seconds 42.5');
    // Both gauges share one query per scrape.
    expect(queryRaw).toHaveBeenCalledOnce();
  });
});
