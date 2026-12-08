import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import {
  Gender,
  GenderPreference,
  GuardianConsentStatus,
  GuardianRelation,
  LearnerLevel,
  Specialization,
} from '../../generated/prisma/enums.js';
import { pastDateSchema, phoneSchema } from '../identity/index.js';

const nameSchema = z.string().trim().min(2).max(120);

export const learnerSchema = z.strictObject({
  learningObjective: z.enum(Specialization),
  currentLevel: z.enum(LearnerLevel),
  genderPreference: z.enum(GenderPreference).default('ANY'),
});

export type LearnerInput = z.infer<typeof learnerSchema>;

/** Guardian details a minor gives at sign-up (PRD §5). */
export const guardianContactSchema = z.strictObject({
  fullName: nameSchema,
  email: z.email().transform((email) => email.toLowerCase()),
  phone: phoneSchema,
  relation: z.enum(GuardianRelation),
});

export type GuardianContactInput = z.infer<typeof guardianContactSchema>;

export const addChildSchema = z.strictObject({
  fullName: nameSchema,
  dateOfBirth: pastDateSchema,
  gender: z.enum(Gender),
  relation: z.enum(GuardianRelation).default('GUARDIAN'),
  learningObjective: z.enum(Specialization),
  currentLevel: z.enum(LearnerLevel),
  genderPreference: z.enum(GenderPreference).default('ANY'),
  /** The parent consents to class monitoring for this child (PRD §11). */
  acceptMonitoring: z.literal(true),
});

export type AddChildBody = z.infer<typeof addChildSchema>;

export const childSchema = z.object({
  /** The child's user ID. Learner endpoints take `studentId` instead. */
  id: z.uuid(),
  /**
   * The child's learner (student profile) ID: use it for bookings
   * (`studentId`) and /students/:id/progress, assignments and certificates.
   */
  studentId: z.uuid(),
  fullName: z.string(),
  dateOfBirth: z.iso.date().nullable(),
  gender: z.enum(Gender).nullable(),
  relation: z.enum(GuardianRelation),
  learningObjective: z.enum(Specialization),
  currentLevel: z.enum(LearnerLevel),
  genderPreference: z.enum(GenderPreference),
  /** True for a minor who signed up with their own login and named this parent as guardian. */
  hasLogin: z.boolean(),
  /** The parent archived the profile: no new bookings or classes. */
  archived: z.boolean(),
  guardianConsentStatus: z.enum(GuardianConsentStatus),
  /** This parent is the primary guardian (pays and receives notices). */
  isPrimary: z.boolean(),
});

export type ChildResponse = z.infer<typeof childSchema>;

/**
 * A parent corrects a child profile. Name, date of birth and gender apply only
 * to children without a login; a minor with a login keeps those up to date
 * in their own settings.
 */
export const updateChildSchema = patchOf(
  z.object({
    fullName: nameSchema,
    dateOfBirth: pastDateSchema,
    gender: z.enum(Gender),
    relation: z.enum(GuardianRelation),
    learningObjective: z.enum(Specialization),
    currentLevel: z.enum(LearnerLevel),
    genderPreference: z.enum(GenderPreference),
  }),
).refine((body) => Object.keys(body).length > 0, 'Change at least one field.');

export type UpdateChildBody = z.infer<typeof updateChildSchema>;

// ── Guardian confirmation for minors (PRD §5, §28) ────────────────────────

export const GuardianRequestState = {
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  DECLINED: 'DECLINED',
  SUPERSEDED: 'SUPERSEDED',
  EXPIRED: 'EXPIRED',
} as const;

const requestStateSchema = z.enum(GuardianRequestState);

/** What a minor sees about their guardian's confirmation. */
export const guardianConsentViewSchema = z.object({
  status: z.enum(GuardianConsentStatus),
  guardian: z
    .object({
      fullName: z.string(),
      relation: z.enum(GuardianRelation),
      /** Masked, for example "a***@example.com". */
      emailHint: z.string().nullable(),
      /** Masked, for example "+92******4567". */
      phoneHint: z.string().nullable(),
      /** The guardian confirmed with their own account. */
      confirmed: z.boolean(),
    })
    .nullable(),
  request: z
    .object({
      id: z.uuid(),
      state: requestStateSchema,
      expiresAt: z.iso.datetime(),
      lastSentAt: z.iso.datetime().nullable(),
      sentCount: z.int(),
      /** When the learner may send another link; null when they may now. */
      resendAvailableAt: z.iso.datetime().nullable(),
      /** False once the per-request send limit is reached. */
      canResend: z.boolean(),
    })
    .nullable(),
});
export type GuardianConsentView = z.infer<typeof guardianConsentViewSchema>;

/** The learner names a different guardian (only before one has confirmed). */
export const changeGuardianSchema = guardianContactSchema;
export type ChangeGuardianBody = z.infer<typeof changeGuardianSchema>;

/** Public view behind the emailed link: as little as the guardian needs to decide. */
export const guardianLinkViewSchema = z.object({
  state: requestStateSchema,
  /** The learner's first name only. */
  learnerFirstName: z.string(),
  guardianName: z.string(),
  relation: z.enum(GuardianRelation),
  expiresAt: z.iso.datetime(),
});
export type GuardianLinkView = z.infer<typeof guardianLinkViewSchema>;

/** A pending request addressed to the signed-in user's email. */
export const guardianRequestSchema = z.object({
  id: z.uuid(),
  learnerName: z.string(),
  relation: z.enum(GuardianRelation),
  requestedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type GuardianRequestView = z.infer<typeof guardianRequestSchema>;

export const guardianDecisionSchema = z.object({
  state: z.enum(['CONFIRMED', 'DECLINED']),
  /** The learner profile, for linking to it after a confirmation. */
  studentId: z.uuid(),
});
export type GuardianDecisionView = z.infer<typeof guardianDecisionSchema>;
