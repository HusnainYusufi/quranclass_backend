import { PrismaPg } from '@prisma/adapter-pg';
import { randomBytes } from 'node:crypto';
import { inject } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { TEMPLATE_DATABASE } from './env.js';

/** Creates an empty, migrated database for one spec file and returns its URL. */
export async function createDatabase(): Promise<string> {
  const templateUrl = new URL(inject('e2eDatabaseUrl'));
  const name = `e2e_${randomBytes(6).toString('hex')}`;

  const adminUrl = new URL(templateUrl);
  adminUrl.pathname = '/postgres';
  const admin = new PrismaClient({
    adapter: new PrismaPg({ connectionString: adminUrl.toString() }),
  });
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}" TEMPLATE "${TEMPLATE_DATABASE}"`);
  } finally {
    await admin.$disconnect();
  }

  const url = new URL(templateUrl);
  url.pathname = `/${name}`;
  return url.toString();
}
