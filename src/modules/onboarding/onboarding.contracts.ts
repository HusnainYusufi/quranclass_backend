import { z } from 'zod';
import { timeZoneSchema } from '../../common/time/timezone.js';
import { Gender, PreferredLanguage } from '../../generated/prisma/enums.js';
import { countrySchema, pastDateSchema } from '../identity/index.js';
import { guardianContactSchema, learnerSchema } from '../students/index.js';

/** Account types a person may choose. CHILD and STAFF are never self-selected. */
export const OnboardingAccountType = {
  STUDENT: 'STUDENT',
  PARENT: 'PARENT',
  USTAD_APPLICANT: 'USTAD_APPLICANT',
} as const;

export const onboardingSchema = z
  .strictObject({
    accountType: z.enum(OnboardingAccountType),
    dateOfBirth: pastDateSchema,
    country: countrySchema,
    city: z.string().trim().min(1).max(120).optional(),
    gender: z.enum(Gender).optional(),
    preferredLanguage: z.enum(PreferredLanguage),
    timezone: timeZoneSchema,
    acceptTerms: z.literal(true),
    acceptPrivacy: z.literal(true),
    /** Disclosure that classes may be observed by authorized moderators (PRD §11). */
    acceptMonitoring: z.literal(true),
    learner: learnerSchema.optional(),
    guardian: guardianContactSchema.optional(),
  })
  .refine((body) => body.accountType !== 'STUDENT' || body.learner !== undefined, {
    path: ['learner'],
    message: 'Learning objective and level are required for learners.',
  })
  .refine((body) => body.accountType === 'STUDENT' || body.guardian === undefined, {
    path: ['guardian'],
    message: 'Guardian details apply only to learners.',
  });

export type OnboardingBody = z.infer<typeof onboardingSchema>;
