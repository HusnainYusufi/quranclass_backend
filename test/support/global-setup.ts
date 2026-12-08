import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { TestProject } from 'vitest/node';
import { TEMPLATE_DATABASE } from './env.js';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Superuser URL of the throwaway server, pointing at the migrated template database. */
    e2eDatabaseUrl: string;
  }
}

const PRISMA_BIN = resolve(import.meta.dirname, '../../node_modules/.bin/prisma');

/**
 * Starts one throwaway PostgreSQL for the whole run and applies the
 * migrations once to a template database. Each spec file clones the
 * template (see database.ts), so files never see each other's rows.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase(TEMPLATE_DATABASE)
    .withUsername('e2e')
    .withPassword('e2e')
    .withLabels({ 'com.quranclass.purpose': 'e2e-tests' })
    .start();

  const url = container.getConnectionUri();
  execFileSync(PRISMA_BIN, ['migrate', 'deploy'], {
    cwd: resolve(import.meta.dirname, '../..'),
    env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  project.provide('e2eDatabaseUrl', url);

  return async () => {
    await container.stop();
  };
}
