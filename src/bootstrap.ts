import { RequestMethod, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import type { Env } from './config/env.js';

/**
 * HTTP-level setup shared by main.ts and the end-to-end tests, so tests run
 * against the same app the server runs.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  // Behind Nginx in production: trust the proxy's X-Forwarded-For for client IPs.
  app.set('trust proxy', 'loopback, uniquelocal');
  app.use(helmet());
  // LiveKit posts webhooks as application/webhook+json.
  app.useBodyParser('json', {
    type: ['application/json', 'application/webhook+json'],
    limit: '1mb',
  });
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    exposedHeaders: ['x-request-id'],
  });
  // Routes are /api/v1/... (PRD §27); health checks stay at /health/*.
  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
}

export function buildOpenApiDocument(app: NestExpressApplication): OpenAPIObject {
  const options = new DocumentBuilder()
    .setTitle('Quran Class API')
    .setDescription('Errors are RFC 9457 problem details (application/problem+json).')
    .setVersion('1')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, options, {
    operationIdFactory: (controller, method) =>
      `${controller.replace(/Controller$/, '')}_${method}`,
  });
}
