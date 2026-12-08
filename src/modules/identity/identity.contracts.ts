import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import { timeZoneSchema } from '../../common/time/timezone.js';
import {
  AccountType,
  ConsentType,
  Gender,
  PreferredLanguage,
} from '../../generated/prisma/enums.js';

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
  /** A short-lived link to the profile photo, or null. */
  avatarUrl: z.url().nullable(),
  /**
   * For a minor who signed up themself: whether their guardian confirmed
   * (PRD §5). Null for everyone without an own learner profile.
   */
  guardianConsent: z.enum(['NOT_REQUIRED', 'PENDING', 'GRANTED', 'DECLINED']).nullable(),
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

/**
 * `PATCH /me`: details a person keeps up to date themself. The date of birth
 * decides guardian rules, so only support can correct it; email and password
 * live in the Keycloak account console; the phone changes through verification.
 */
export const updateProfileSchema = patchOf(
  z.object({
    fullName: z.string().trim().min(2).max(120),
    city: z.string().trim().min(1).max(120).nullable(),
    country: countrySchema,
    gender: z.enum(Gender).nullable(),
    preferredLanguage: z.enum(PreferredLanguage),
    timezone: timeZoneSchema,
    /** An AVATAR upload of the caller's, or null to remove the photo. */
    avatarFileId: z.uuid().nullable(),
  }),
).refine((body) => Object.keys(body).length > 0, 'Change at least one field.');

export type UpdateProfileBody = z.infer<typeof updateProfileSchema>;

/** Consents a person can accept again from Settings. */
export const ACCEPTABLE_CONSENTS = ['TERMS', 'PRIVACY', 'CLASS_MONITORING'] as const;

export const consentItemSchema = z.object({
  id: z.uuid(),
  type: z.enum(ConsentType),
  version: z.string(),
  subjectUserId: z.uuid(),
  subjectName: z.string(),
  /** The consent is about the caller (not a child they consented for). */
  aboutMe: z.boolean(),
  grantedByMe: z.boolean(),
  createdAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  /** The version is the one in force now. */
  current: z.boolean(),
  /** The caller may withdraw it here (other consents end by closing the account). */
  withdrawable: z.boolean(),
});

export const consentOverviewSchema = z.object({
  items: z.array(consentItemSchema),
  /** Policies the caller has not accepted in their current version. */
  required: z.array(z.object({ type: z.enum(ACCEPTABLE_CONSENTS), version: z.string() })),
});

export type ConsentOverview = z.infer<typeof consentOverviewSchema>;

export const acceptConsentsSchema = z.strictObject({
  types: z.array(z.enum(ACCEPTABLE_CONSENTS)).min(1).max(ACCEPTABLE_CONSENTS.length),
});

export type AcceptConsentsBody = z.infer<typeof acceptConsentsSchema>;
