import { z } from 'zod';

type NoDefault<S> = S extends z.ZodDefault<infer Inner> ? Inner : S;
type PatchShape<T extends z.ZodRawShape> = { [K in keyof T]: z.ZodOptional<NoDefault<T[K]>> };

/**
 * PATCH body from a create schema: every field optional and defaults
 * removed. Zod's `.partial()` keeps defaults, so a PATCH that leaves out
 * `published` would silently reset it to the create default.
 */
export function patchOf<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    const inner = (field instanceof z.ZodDefault ? field.unwrap() : field) as z.ZodType;
    shape[key] = inner.optional();
  }
  return z.strictObject(shape as PatchShape<T>);
}
