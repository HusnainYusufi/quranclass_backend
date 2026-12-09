import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';
import { registerOutboxMetrics } from './infrastructure/observability/metrics.js';
import { startMetricsServer } from './infrastructure/observability/metrics-server.js';
import { PrismaService } from './infrastructure/prisma/prisma.service.js';

/**
 * Background worker: outbox dispatch, sweepers and notification delivery,
 * without HTTP (ARCHITECTURE §4.3). Run with RUN_JOBS=true; the API runs with
 * RUN_JOBS=false in production. With METRICS_PORT set it also serves
 * /metrics and /health/live on that port (docs/ops/observability.md).
 */
async function bootstrap(): Promise<void> {
  process.env['RUN_JOBS'] = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const metricsPort = config.get('METRICS_PORT', { infer: true });
  if (metricsPort) {
    registerOutboxMetrics(app.get(PrismaService));
    startMetricsServer(
      metricsPort,
      config.get('METRICS_TOKEN', { infer: true }),
      config.get('NODE_ENV', { infer: true }) === 'production',
    );
  }
}

await bootstrap();
