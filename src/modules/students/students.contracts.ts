import { z } from 'zod';
import {
  Gender,
  GenderPreference,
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
});

export type ChildResponse = z.infer<typeof childSchema>;
