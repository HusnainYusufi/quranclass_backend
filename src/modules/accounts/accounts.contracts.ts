import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import { timeZoneSchema } from '../../common/time/timezone.js';
import { Gender, PreferredLanguage } from '../../generated/prisma/enums.js';
import { countrySchema, pastDateSchema } from '../identity/index.js';

/** Why an account cannot close yet. */
export const CLOSURE_BLOCKERS = ['staff', 'ustad', 'open-bookings'] as const;

export const closureCheckSchema = z.object({
  allowed: z.boolean(),
  blockers: z.array(
    z.object({
      code: z.enum(CLOSURE_BLOCKERS),
      /** For "open-bookings": how many bookings or requests are still open. */
      count: z.number().int().nullable(),
    }),
  ),
  /** Children without a login of their own who close with this account. */
  childrenToDeactivate: z.array(z.object({ userId: z.uuid(), fullName: z.string() })),
});
export type ClosureCheckView = z.infer<typeof closureCheckSchema>;

/** `POST /me/account/closure`: the person confirms they want to close their account. */
export const closeAccountSchema = z.strictObject({
  confirm: z.literal(true),
  reason: z.string().trim().max(500).optional(),
});
export type CloseAccountBody = z.infer<typeof closeAccountSchema>;

/** Staff actions on a customer account always carry a reason for the audit log. */
export const accountStatusActionSchema = z.strictObject({
  reason: z.string().trim().min(3).max(500),
});
export type AccountStatusActionBody = z.infer<typeof accountStatusActionSchema>;

/** `PATCH /admin/users/:id`: staff corrections to a student, parent or child account. */
export const adminUpdateUserSchema = patchOf(
  z.object({
    fullName: z.string().trim().min(2).max(120),
    dateOfBirth: pastDateSchema,
    gender: z.enum(Gender).nullable(),
    city: z.string().trim().min(1).max(120).nullable(),
    country: countrySchema,
    preferredLanguage: z.enum(PreferredLanguage),
    timezone: timeZoneSchema,
  }),
).refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type AdminUpdateUserBody = z.infer<typeof adminUpdateUserSchema>;

export const familyViewSchema = z.object({
  children: z.array(
    z.object({
      userId: z.uuid(),
      studentId: z.uuid(),
      fullName: z.string(),
      relation: z.string(),
      isPrimary: z.boolean(),
      hasLogin: z.boolean(),
      status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']),
      archived: z.boolean(),
      guardianConsent: z.enum(['NOT_REQUIRED', 'PENDING', 'GRANTED', 'DECLINED']),
    }),
  ),
  guardians: z.array(
    z.object({
      /** Null while the guardian has no account (a named contact only). */
      userId: z.uuid().nullable(),
      fullName: z.string(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      relation: z.string(),
      isPrimary: z.boolean(),
    }),
  ),
  consentRequests: z.array(
    z.object({
      id: z.uuid(),
      state: z.enum(['PENDING', 'CONFIRMED', 'DECLINED', 'SUPERSEDED', 'EXPIRED']),
      createdAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
      sentCount: z.number().int(),
      decidedAt: z.iso.datetime().nullable(),
    }),
  ),
});
