import * as Sentry from '@sentry/nestjs';
import { redactSecretPaths } from './common/http/redact-url.js';

/**
 * Error tracking (docs/ops/observability.md). Loaded before the app with
 * `node --import ./dist/instrument.js dist/main.js` (and dist/worker.js) so
 * Sentry can instrument modules as they load. Does nothing unless SENTRY_DSN
 * is set. Request bodies, cookies and auth headers never leave the server:
 * bodies can carry CNIC and bank account numbers (PRD §28).
 */
const dsn = process.env['SENTRY_DSN'];

if (dsn) {
  const sampleRate = Number(process.env['SENTRY_TRACES_SAMPLE_RATE'] ?? '0');
  Sentry.init({
    dsn,
    environment: process.env['SENTRY_ENVIRONMENT'] ?? process.env['NODE_ENV'] ?? 'development',
    release: process.env['APP_VERSION'] || undefined,
    tracesSampleRate: Number.isFinite(sampleRate) ? Math.min(Math.max(sampleRate, 0), 1) : 0,
    // SDK v11 collects bodies, cookies and headers by default: switch that off.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [],
      httpHeaders: {
        request: { deny: ['authorization', 'cookie', 'x-qc-proxy-secret'] },
        response: false,
      },
    },
    // Second line of defence if an integration attaches request data anyway.
    beforeSend(event) {
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        if (event.request.url) {
          event.request.url = redactSecretPaths(event.request.url);
        }
        if (event.request.headers) {
          delete event.request.headers['authorization'];
          delete event.request.headers['cookie'];
          delete event.request.headers['x-qc-proxy-secret'];
        }
      }
      return event;
    },
  });
}
