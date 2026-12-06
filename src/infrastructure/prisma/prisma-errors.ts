import { Prisma } from '../../generated/prisma/client.js';

/** A unique constraint rejected the write (Prisma error P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Prisma's own error codes, such as P2002, are not PostgreSQL SQLSTATE codes. */
const SQLSTATE = /^(?!P\d{4}$)[0-9A-Z]{5}$/;

/**
 * Every PostgreSQL SQLSTATE code in the error chain. Driver-adapter errors
 * carry the original code in `cause`, `meta.driverAdapterError` or
 * `originalCode`, while the top-level `code` is a Prisma code (for example
 * an exclusion violation surfaces as P2039 with 23P01 underneath).
 */
export function postgresCodes(error: unknown): string[] {
  const codes: string[] = [];
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== 'object' || seen.has(current)) {
      continue;
    }
    seen.add(current);
    const record = current as Record<string, unknown>;
    for (const candidate of [record['code'], record['originalCode']]) {
      if (typeof candidate === 'string' && SQLSTATE.test(candidate)) {
        codes.push(candidate);
      }
    }
    queue.push(record['cause'], record['meta']);
    const meta = record['meta'];
    if (meta && typeof meta === 'object') {
      queue.push((meta as Record<string, unknown>)['driverAdapterError']);
    }
  }
  return codes;
}

/** The first PostgreSQL SQLSTATE code in the error chain, or null. */
export function postgresCode(error: unknown): string | null {
  return postgresCodes(error)[0] ?? null;
}

/** An exclusion constraint rejected the write: an overlapping session (23P01). */
export function isExclusionViolation(error: unknown): boolean {
  return (
    postgresCodes(error).includes('23P01') ||
    (error instanceof Error && /exclusion constraint|23P01/.test(error.message))
  );
}
