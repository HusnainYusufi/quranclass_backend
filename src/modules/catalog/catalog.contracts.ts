import { z } from 'zod';
import { BookingType } from '../../generated/prisma/enums.js';

export const packageSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  nameUr: z.string().nullable(),
  description: z.string().nullable(),
  descriptionUr: z.string().nullable(),
  type: z.enum(BookingType),
  sessionsPerWeek: z.int(),
  durationMinutes: z.int(),
  sessionCount: z.int(),
  fixedPriceMinor: z.int().nullable(),
  active: z.boolean(),
  sortOrder: z.int(),
});
export type PackageResponse = z.infer<typeof packageSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);

const packageFields = {
  name: text(120),
  nameUr: text(120).nullable().optional(),
  description: text(1000).nullable().optional(),
  descriptionUr: text(1000).nullable().optional(),
  sessionsPerWeek: z.int().min(0).max(7),
  durationMinutes: z.int().min(10).max(180),
  sessionCount: z.int().min(1).max(60).default(1),
  fixedPriceMinor: z.int().min(0).max(100_000_000).nullable().optional(),
  active: z.boolean().default(true),
  sortOrder: z.int().min(0).max(1000).default(0),
};

function checkShape(
  body: { type?: BookingType; sessionsPerWeek?: number; fixedPriceMinor?: number | null },
  context: z.RefinementCtx,
): void {
  if (body.type !== undefined && body.sessionsPerWeek !== undefined) {
    if ((body.type === 'MONTHLY') !== body.sessionsPerWeek > 0) {
      context.addIssue({
        code: 'custom',
        path: ['sessionsPerWeek'],
        message: 'Only monthly packages have classes per week, and they need at least one.',
      });
    }
  }
  if (body.type === 'CUSTOM' && (body.fixedPriceMinor ?? null) === null) {
    context.addIssue({
      code: 'custom',
      path: ['fixedPriceMinor'],
      message: 'A custom package needs a fixed price.',
    });
  }
}

export const createPackageSchema = z
  .object({
    key: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{1,60}$/, 'Use lower-case letters, digits and dashes.'),
    type: z.enum(BookingType),
    ...packageFields,
  })
  .superRefine(checkShape);
export type CreatePackageBody = z.infer<typeof createPackageSchema>;

/** The key and type never change: requests and bookings refer to them. */
export const updatePackageSchema = z
  .object({
    name: packageFields.name.optional(),
    nameUr: packageFields.nameUr,
    description: packageFields.description,
    descriptionUr: packageFields.descriptionUr,
    durationMinutes: packageFields.durationMinutes.optional(),
    sessionCount: z.int().min(1).max(60).optional(),
    sessionsPerWeek: packageFields.sessionsPerWeek.optional(),
    fixedPriceMinor: packageFields.fixedPriceMinor,
    active: z.boolean().optional(),
    sortOrder: z.int().min(0).max(1000).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdatePackageBody = z.infer<typeof updatePackageSchema>;
