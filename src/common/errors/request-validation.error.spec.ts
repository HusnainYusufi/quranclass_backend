import { z } from 'zod';
import { toRequestValidationError } from './request-validation.error.js';

function issuesOf(schema: z.ZodType, value: unknown) {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a validation failure');
  return toRequestValidationError(result.error.issues).issues;
}

describe('toRequestValidationError', () => {
  it('joins nested paths with dots', () => {
    const schema = z.object({ languages: z.array(z.string()) });
    expect(issuesOf(schema, { languages: ['ur', 3] })).toEqual([
      { path: 'languages.1', message: expect.any(String) },
    ]);
  });

  it('names each unknown key in a strict object', () => {
    const schema = z.strictObject({ limit: z.number().optional() });
    const issues = issuesOf(schema, { limit: 5, pgae: 2, sort: 'x' });
    expect(issues.map((issue) => issue.path)).toEqual(['pgae', 'sort']);
  });

  it('keeps the parent path for unknown keys deeper down', () => {
    const schema = z.object({ filter: z.strictObject({ status: z.string() }) });
    expect(issuesOf(schema, { filter: { status: 'A', extra: 1 } })[0]?.path).toBe('filter.extra');
  });
});
