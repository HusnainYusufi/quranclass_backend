import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../../src/bootstrap.js';
import { JWT_KEY_SET } from '../../src/common/auth/access-token.verifier.js';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service.js';
import { createDatabase } from './database.js';
import { ISSUER, KEYCLOAK_AUDIENCE, testEnv, UNSET_VARIABLES } from './env.js';
import { TokenIssuer } from './tokens.js';

export interface TestApp {
  readonly app: INestApplication;
  /** Supertest client bound to the app's HTTP server. */
  readonly http: ReturnType<typeof request>;
  readonly prisma: PrismaService;
  readonly tokens: TokenIssuer;
  close(): Promise<void>;
}

export interface TestAppOptions {
  /** Overrides for the test environment, for example a low RATE_LIMIT_PER_MINUTE. */
  readonly env?: Record<string, string>;
}

/**
 * Boots the real AppModule against a fresh database, configured exactly as
 * main.ts does (configureApp), with one change: access tokens are verified
 * against a local key set instead of Keycloak's JWKS endpoint.
 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const databaseUrl = await createDatabase();
  for (const name of UNSET_VARIABLES) {
    delete process.env[name];
  }
  Object.assign(process.env, testEnv(databaseUrl), options.env);

  const tokens = await TokenIssuer.create(ISSUER, KEYCLOAK_AUDIENCE);
  // Imported after the environment is set: ConfigModule reads it when AppModule loads.
  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(JWT_KEY_SET)
    .useValue(tokens.keySet)
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bufferLogs: true,
    rawBody: true,
  });
  configureApp(app);
  await app.init();

  return {
    app,
    http: request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    tokens,
    close: () => app.close(),
  };
}
