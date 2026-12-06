import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { patchOf } from './patch-schema.js';

const create = z.strictObject({
  title: z.string().min(1),
  published: z.boolean().default(true),
  tags: z.array(z.string()).default([]),
});

describe('patchOf', () => {
  it('leaves omitted fields out instead of applying create defaults', () => {
    expect(patchOf(create).parse({ title: 'New title' })).toEqual({ title: 'New title' });
  });

  it('still validates the fields that are sent', () => {
    expect(patchOf(create).safeParse({ title: '' }).success).toBe(false);
    expect(patchOf(create).parse({ published: false })).toEqual({ published: false });
  });

  it('rejects unknown keys', () => {
    expect(patchOf(create).safeParse({ title: 'x', other: 1 }).success).toBe(false);
  });
});
