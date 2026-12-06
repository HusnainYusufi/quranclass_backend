import { describe, expect, it } from 'vitest';
import { isExclusionViolation, postgresCode } from './prisma-errors.js';

describe('postgres error codes', () => {
  it('finds 23P01 under a Prisma P-code from the driver adapter', () => {
    const error = Object.assign(new Error('Raw query failed'), {
      code: 'P2039',
      meta: { driverAdapterError: { cause: { originalCode: '23P01', kind: 'postgres' } } },
    });
    expect(postgresCode(error)).toBe('23P01');
    expect(isExclusionViolation(error)).toBe(true);
  });

  it('ignores Prisma codes and unrelated errors', () => {
    const error = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    expect(postgresCode(error)).toBeNull();
    expect(isExclusionViolation(error)).toBe(false);
  });
});
