import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';

/**
 * Background worker: outbox dispatch, sweepers and notification delivery,
 * without HTTP (ARCHITECTURE §4.3). Run with RUN_JOBS=true; the API runs with
 * RUN_JOBS=false in production.
 */
async function bootstrap(): Promise<void> {
  process.env['RUN_JOBS'] = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
}

await bootstrap();
