import { z } from 'zod';
import { AccountType, Gender, PreferredLanguage } from '../../generated/prisma/enums.js';

export const meSchema = z.object({
  id: z.uuid(),
  email: z.email().nullable(),
  fullName: z.string(),
  phone: z.string().nullable(),
  phoneVerified: z.boolean(),
  gender: z.enum(Gender).nullable(),
  dateOfBirth: z.iso.date().nullable(),
  country: z.string().nullable(),
  city: z.string().nullable(),
  timezone: z.string(),
  preferredLanguage: z.enum(PreferredLanguage),
  accountType: z.enum(AccountType).nullable(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
  /** False until onboarding is complete. Staff count as onboarded. */
  onboarded: z.boolean(),
  /**
   * The caller's own learner profile, or null. Parents act for their children
   * through GET /me/children instead.
   */
  studentProfileId: z.uuid().nullable(),
});

export type MeResponse = z.infer<typeof meSchema>;

/** E.164 phone number, for example +923001234567. Spaces and dashes are removed. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s()-]/g, ''))
  .pipe(
    z.string().regex(/^\+[1-9]\d{6,14}$/, 'Use international format, for example +923001234567.'),
  );

/** A calendar date "YYYY-MM-DD" that is in the past, parsed to a UTC midnight Date. */
export const pastDateSchema = z.iso
  .date()
  .transform((value) => new Date(`${value}T00:00:00Z`))
  .refine((date) => date.getTime() < Date.now(), 'The date must be in the past.')
  .refine((date) => date.getUTCFullYear() >= 1900, 'The date is too far in the past.');

export const countrySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Use an ISO 3166-1 alpha-2 code, for example PK.');

export function isoDate(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}
