import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { timeZoneSchema } from '../../common/time/timezone.js';
import {
  AgeGroup,
  ApplicationStatus,
  DocumentStatus,
  DocumentType,
  FileStatus,
  Gender,
  InterviewMode,
  InterviewStatus,
  PayoutMethod,
  ProposalStatus,
  QualificationType,
  Recommendation,
  Specialization,
  TeacherRank,
  TeacherStatus,
  VerificationResult,
  VerificationType,
} from '../../generated/prisma/enums.js';
import { countrySchema, pastDateSchema, phoneSchema } from '../identity/index.js';
import { CATALOG_SORTS, DAY_PART_KEYS, type DayPart, WEEKDAYS } from './domain/catalog-search.js';

const unique = <T>(values: T[]): T[] => [...new Set(values)];

export const languageSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2,3}$/, 'Use an ISO 639 language code, for example "ur".');

const languagesSchema = z.array(languageSchema).min(1).max(10).transform(unique);
const specializationsSchema = z.array(z.enum(Specialization)).min(1).transform(unique);
const ageGroupsSchema = z.array(z.enum(AgeGroup)).min(1).transform(unique);
const nameSchema = z.string().trim().min(2).max(120);
const moneyMinorSchema = z.int().min(0).max(100_000_000);
const reasonSchema = z.string().trim().min(3).max(1000);

/** Credentials shown as badges; a subset of qualification types. */
export const CREDENTIAL_TYPES = ['HAFIZ', 'QARI', 'ALIM', 'TAJWEED', 'IJAZAH'] as const;
const publicRankSchema = z.enum(['CERTIFIED', 'ADVANCED', 'EXPERT']);

// ── Public marketplace (PRD §7) ────────────────────────────────────────────

export const teacherCardSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  gender: z.enum(Gender),
  photoUrl: z.url().nullable(),
  headline: z.string().nullable(),
  yearsExperience: z.int(),
  languages: z.array(z.string()),
  specializations: z.array(z.enum(Specialization)),
  credentials: z.array(z.enum(CREDENTIAL_TYPES)),
  rank: publicRankSchema,
  rating: z.object({ average: z.number().nullable(), count: z.int() }),
  completedClasses: z.int(),
  activeStudents: z.int(),
  rates: z.object({
    currency: z.string(),
    hourlyMinor: z.int().nullable(),
    monthlyMinor: z.int().nullable(),
  }),
  offersTrial: z.boolean(),
  acceptingBookings: z.boolean(),
  timezone: z.string(),
});

export const teacherPublicProfileSchema = teacherCardSchema.extend({
  bio: z.string().nullable(),
  ageGroups: z.array(z.enum(AgeGroup)),
  qualifications: z.array(
    z.object({
      type: z.enum(QualificationType),
      title: z.string(),
      institution: z.string().nullable(),
      year: z.int().nullable(),
    }),
  ),
  introVideoUrl: z.url().nullable(),
});

export const teacherCardPageSchema = pageSchema(teacherCardSchema);

export type TeacherCard = z.infer<typeof teacherCardSchema>;
export type TeacherPublicProfile = z.infer<typeof teacherPublicProfileSchema>;

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

/** "MON,WED" or repeated params; upper-cased, de-duplicated. */
function csvEnum<const T extends readonly [string, ...string[]]>(values: T) {
  return z
    .union([z.string(), z.array(z.string())])
    .transform((input) =>
      (Array.isArray(input) ? input : [input])
        .flatMap((part) => part.split(','))
        .map((part) => part.trim().toUpperCase())
        .filter((part) => part.length > 0),
    )
    .pipe(z.array(z.enum(values)).min(1).max(values.length))
    .transform(unique);
}

/**
 * Marketplace search (PRD §7, AC-07). Unknown parameters are refused (400),
 * so a misspelt filter never silently returns the unfiltered list.
 * `days` and `times` are read in `tz` (the searcher's zone, default Asia/Karachi)
 * and match Ustads whose weekly windows hold at least one 30-minute class then.
 */
export const catalogQuerySchema = z.strictObject({
  ...pageQuerySchema.shape,
  q: z.string().trim().min(1).max(80).optional(),
  specialization: z.enum(Specialization).optional(),
  language: languageSchema.optional(),
  gender: z.enum(Gender).optional(),
  rank: publicRankSchema.optional(),
  minExperience: z.coerce.number().int().min(0).max(80).optional(),
  /** Average rating from 1 to 5; Ustads without ratings are left out. */
  minRating: z.coerce.number().min(1).max(5).multipleOf(0.5).optional(),
  minHourlyFeeMinor: z.coerce.number().int().min(0).optional(),
  maxHourlyFeeMinor: z.coerce.number().int().min(0).optional(),
  minMonthlyFeeMinor: z.coerce.number().int().min(0).optional(),
  maxMonthlyFeeMinor: z.coerce.number().int().min(0).optional(),
  days: csvEnum(WEEKDAYS).optional(),
  times: csvEnum(DAY_PART_KEYS as [DayPart, ...DayPart[]]).optional(),
  tz: timeZoneSchema.default('Asia/Karachi'),
  trial: booleanQuery.optional(),
  sort: z.enum(CATALOG_SORTS).default('recommended'),
});

export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

// ── Applicant (PRD §6) ─────────────────────────────────────────────────────

/** 13-digit CNIC; dashes allowed in input (12345-1234567-1). */
const cnicSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/-/g, ''))
  .pipe(z.string().regex(/^\d{13}$/, 'Enter the 13-digit CNIC number.'));

const referenceSchema = z.strictObject({
  name: nameSchema,
  relation: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  email: z.email().optional(),
});

export type TeacherReference = z.infer<typeof referenceSchema>;
export const referencesSchema = z.array(referenceSchema).max(5);

export const startApplicationSchema = z.strictObject({
  displayName: nameSchema,
  gender: z.enum(Gender),
});

export const updateApplicationSchema = z
  .strictObject({
    displayName: nameSchema.optional(),
    gender: z.enum(Gender).optional(),
    dateOfBirth: pastDateSchema.optional(),
    city: z.string().trim().min(1).max(120).optional(),
    country: countrySchema.optional(),
    cnic: cnicSchema.optional(),
    institute: z.string().trim().max(200).nullable().optional(),
    yearsExperience: z.int().min(0).max(80).optional(),
    experienceSummary: z.string().trim().max(4000).nullable().optional(),
    specializations: specializationsSchema.optional(),
    languages: languagesSchema.optional(),
    ageGroups: ageGroupsSchema.optional(),
    timezone: timeZoneSchema.optional(),
    availabilityNote: z.string().trim().max(1000).nullable().optional(),
    expectedHourlyFeeMinor: moneyMinorSchema.nullable().optional(),
    expectedMonthlyFeeMinor: moneyMinorSchema.nullable().optional(),
    headline: z.string().trim().max(160).nullable().optional(),
    bio: z.string().trim().max(4000).nullable().optional(),
    references: referencesSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Send at least one field to change.');

export const addQualificationSchema = z.strictObject({
  type: z.enum(QualificationType),
  title: z.string().trim().min(2).max(200),
  institution: z.string().trim().max(200).optional(),
  year: z.int().min(1900).max(2200).optional(),
  /** A CERTIFICATE document already attached to this application. */
  documentId: z.uuid().optional(),
});

export const attachDocumentSchema = z.strictObject({
  type: z.enum(DocumentType),
  fileId: z.uuid(),
});

const payoutAccountFields = {
  method: z.enum(PayoutMethod),
  accountTitle: nameSchema,
  /** IBAN, account number or mobile wallet number. */
  accountNumber: z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9+]{6,34}$/, 'Enter a valid account or wallet number.')),
  bankName: z.string().trim().min(2).max(120).optional(),
};

const bankNameRule = {
  check: (body: { method: PayoutMethod; bankName?: string | undefined }) =>
    body.method !== 'BANK_TRANSFER' || body.bankName !== undefined,
  params: { path: ['bankName'], message: 'Bank name is required for bank transfers.' },
};

export const payoutAccountSchema = z
  .strictObject(payoutAccountFields)
  .refine(bankNameRule.check, bankNameRule.params);

/** `POST /me/payout-accounts`: a new account; existing ones are never edited in place. */
export const addPayoutAccountSchema = z
  .strictObject({ ...payoutAccountFields, makeDefault: z.boolean().default(false) })
  .refine(bankNameRule.check, bankNameRule.params);
export type AddPayoutAccountBody = z.infer<typeof addPayoutAccountSchema>;

export const ownPayoutAccountSchema = z.object({
  id: z.uuid(),
  method: z.enum(PayoutMethod),
  accountTitle: z.string(),
  accountLast4: z.string(),
  bankName: z.string().nullable(),
  isDefault: z.boolean(),
  verifiedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export const ownPayoutAccountListSchema = z.object({ items: z.array(ownPayoutAccountSchema) });
export type OwnPayoutAccountView = z.infer<typeof ownPayoutAccountSchema>;

export const submitApplicationSchema = z.strictObject({
  acceptAgreement: z.literal(true),
  acceptCodeOfConduct: z.literal(true),
});

export type StartApplicationBody = z.infer<typeof startApplicationSchema>;
export type UpdateApplicationBody = z.infer<typeof updateApplicationSchema>;
export type AddQualificationBody = z.infer<typeof addQualificationSchema>;
export type AttachDocumentBody = z.infer<typeof attachDocumentSchema>;
export type PayoutAccountBody = z.infer<typeof payoutAccountSchema>;

const documentViewSchema = z.object({
  id: z.uuid(),
  type: z.enum(DocumentType),
  status: z.enum(DocumentStatus),
  reviewNote: z.string().nullable(),
  file: z.object({
    id: z.uuid(),
    status: z.enum(FileStatus),
    contentType: z.string(),
    originalName: z.string().nullable(),
    sizeBytes: z.int(),
  }),
  createdAt: z.iso.datetime(),
});

const qualificationViewSchema = z.object({
  id: z.uuid(),
  type: z.enum(QualificationType),
  title: z.string(),
  institution: z.string().nullable(),
  year: z.int().nullable(),
  documentId: z.uuid().nullable(),
  verified: z.boolean(),
});

const interviewSlotSchema = z.object({
  id: z.uuid(),
  scheduledAt: z.iso.datetime(),
  durationMinutes: z.int(),
  mode: z.enum(InterviewMode),
  meetingUrl: z.string().nullable(),
  /** Address of an IN_PERSON interview. */
  location: z.string().nullable(),
  status: z.enum(InterviewStatus),
});

/** What the applicant sees. No scores, reviewer notes or verification results. */
export const applicationSchema = z.object({
  id: z.uuid(),
  teacherId: z.uuid(),
  status: z.enum(ApplicationStatus),
  displayName: z.string(),
  gender: z.enum(Gender),
  dateOfBirth: z.iso.date().nullable(),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  cnicLast4: z.string().nullable(),
  institute: z.string().nullable(),
  yearsExperience: z.int(),
  experienceSummary: z.string().nullable(),
  specializations: z.array(z.enum(Specialization)),
  languages: z.array(z.string()),
  ageGroups: z.array(z.enum(AgeGroup)),
  timezone: z.string(),
  availabilityNote: z.string().nullable(),
  expectedHourlyFeeMinor: z.int().nullable(),
  expectedMonthlyFeeMinor: z.int().nullable(),
  currency: z.string(),
  headline: z.string().nullable(),
  bio: z.string().nullable(),
  references: referencesSchema,
  documents: z.array(documentViewSchema),
  qualifications: z.array(qualificationViewSchema),
  payoutAccount: z
    .object({
      method: z.enum(PayoutMethod),
      accountTitle: z.string(),
      accountLast4: z.string(),
      bankName: z.string().nullable(),
    })
    .nullable(),
  interview: interviewSlotSchema.nullable(),
  documentsRequestNote: z.string().nullable(),
  decisionReason: z.string().nullable(),
  submittedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type ApplicationView = z.infer<typeof applicationSchema>;

/** `GET /teacher-applications/me`: the applicant's view plus when they may apply again. */
export const ownApplicationSchema = applicationSchema.extend({
  /** Set while the latest application is REJECTED: the first moment a new one is accepted. */
  reapplyAvailableFrom: z.iso.datetime().nullable(),
});

export type OwnApplicationView = z.infer<typeof ownApplicationSchema>;

// ── Staff (PRD §6, §18) ────────────────────────────────────────────────────

const assessmentViewSchema = z.object({
  recitation: z.int(),
  tajweed: z.int(),
  teaching: z.int(),
  communication: z.int(),
  experience: z.int(),
  professionalism: z.int(),
  technical: z.int(),
  /** Weighted score, for example 77.25. */
  score: z.number(),
  rank: z.enum(TeacherRank),
  safeguardingPassed: z.boolean(),
  criticalFailure: z.boolean(),
  criticalFailureNote: z.string().nullable(),
  recommendation: z.enum(Recommendation),
  notes: z.string().nullable(),
  assessedById: z.uuid(),
  createdAt: z.iso.datetime(),
});

export const interviewSchema = interviewSlotSchema.extend({
  applicationId: z.uuid(),
  interviewerId: z.uuid(),
  cancelReason: z.string().nullable(),
  assessment: assessmentViewSchema.nullable(),
});

export type InterviewView = z.infer<typeof interviewSchema>;

export const adminApplicationSchema = applicationSchema.extend({
  userId: z.uuid(),
  reviewerId: z.uuid().nullable(),
  reviewStartedAt: z.iso.datetime().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  contact: z.object({
    fullName: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  /** Another application with the same CNIC exists for a different person. */
  duplicateCnic: z.boolean(),
  verificationChecks: z.array(
    z.object({
      type: z.enum(VerificationType),
      result: z.enum(VerificationResult),
      notes: z.string().nullable(),
      checkedById: z.uuid().nullable(),
      checkedAt: z.iso.datetime().nullable(),
    }),
  ),
  interviews: z.array(interviewSchema),
});

export type AdminApplicationView = z.infer<typeof adminApplicationSchema>;

export const applicationSummarySchema = z.object({
  id: z.uuid(),
  teacherId: z.uuid(),
  status: z.enum(ApplicationStatus),
  displayName: z.string(),
  gender: z.enum(Gender),
  specializations: z.array(z.enum(Specialization)),
  submittedAt: z.iso.datetime().nullable(),
  reviewerId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
});

export const applicationSummaryPageSchema = pageSchema(applicationSummarySchema);
export type ApplicationSummary = z.infer<typeof applicationSummarySchema>;

export const applicationListQuerySchema = pageQuerySchema.extend({
  status: z.enum(ApplicationStatus).optional(),
  /** Names, emails, phones and reference numbers (PRD §18 searchable tables). */
  q: z.string().trim().min(2).max(100).optional(),
});

export type ApplicationListQuery = z.infer<typeof applicationListQuerySchema>;

export const noteSchema = z.strictObject({ note: reasonSchema });
export const reasonBodySchema = z.strictObject({ reason: reasonSchema });

export const verificationCheckBodySchema = z.strictObject({
  result: z.enum(VerificationResult),
  notes: z.string().trim().max(2000).optional(),
});

export const reviewDocumentSchema = z.strictObject({
  status: z.enum(['ACCEPTED', 'REJECTED']),
  note: z.string().trim().max(1000).optional(),
});

export const scheduleInterviewSchema = z
  .strictObject({
    applicationId: z.uuid(),
    interviewerId: z.uuid(),
    scheduledAt: z.iso
      .datetime({ offset: true })
      .transform((value) => new Date(value))
      .refine((date) => date.getTime() > Date.now(), 'The interview must be in the future.'),
    durationMinutes: z.int().min(10).max(240).default(45),
    mode: z.enum(InterviewMode),
    meetingUrl: z.url({ protocol: /^https$/ }).optional(),
    location: z.string().trim().min(3).max(300).optional(),
  })
  .refine((body) => body.mode !== 'EXTERNAL_LINK' || body.meetingUrl !== undefined, {
    path: ['meetingUrl'],
    message: 'A meeting link is required for external interviews.',
  })
  .refine((body) => body.mode !== 'IN_PERSON' || body.location !== undefined, {
    path: ['location'],
    message: 'An address is required for in-person interviews.',
  });

export type ScheduleInterviewBody = z.infer<typeof scheduleInterviewSchema>;

const scoreSchema = z.int().min(0).max(100);

export const interviewAssessmentSchema = z
  .strictObject({
    recitation: scoreSchema,
    tajweed: scoreSchema,
    teaching: scoreSchema,
    communication: scoreSchema,
    experience: scoreSchema,
    professionalism: scoreSchema,
    technical: scoreSchema,
    safeguardingPassed: z.boolean(),
    criticalFailure: z.boolean().default(false),
    criticalFailureNote: z.string().trim().min(3).max(2000).optional(),
    recommendation: z.enum(Recommendation),
    notes: z.string().trim().max(4000).optional(),
  })
  .refine((body) => !body.criticalFailure || body.criticalFailureNote !== undefined, {
    path: ['criticalFailureNote'],
    message: 'Describe the critical failure.',
  });

export type InterviewAssessmentBody = z.infer<typeof interviewAssessmentSchema>;

export const approveTeacherSchema = z
  .strictObject({
    /** Overrides the rank from the interview score; needs a reason. */
    rank: publicRankSchema.optional(),
    rankOverrideReason: reasonSchema.optional(),
    hourlyRateMinor: moneyMinorSchema.nullable().optional(),
    monthlyRateMinor: moneyMinorSchema.nullable().optional(),
    offersTrial: z.boolean().default(true),
  })
  .refine(
    (body) => (body.hourlyRateMinor ?? null) !== null || (body.monthlyRateMinor ?? null) !== null,
    {
      path: ['hourlyRateMinor'],
      message: 'Approve at least one rate.',
    },
  );

export type ApproveTeacherBody = z.infer<typeof approveTeacherSchema>;

export const adminTeacherSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  status: z.enum(TeacherStatus),
  displayName: z.string(),
  gender: z.enum(Gender),
  rank: z.enum(TeacherRank).nullable(),
  hourlyRateMinor: z.int().nullable(),
  monthlyRateMinor: z.int().nullable(),
  currency: z.string(),
  offersTrial: z.boolean(),
  acceptingBookings: z.boolean(),
  statusReason: z.string().nullable(),
  approvedAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const adminTeacherPageSchema = pageSchema(adminTeacherSchema);
export type AdminTeacherView = z.infer<typeof adminTeacherSchema>;

export const adminTeacherListQuerySchema = pageQuerySchema.extend({
  status: z.enum(TeacherStatus).optional(),
});

export type AdminTeacherListQuery = z.infer<typeof adminTeacherListQuerySchema>;

/** Ustad picker for staff outside teacher management (commission rules, reports). */
export const teacherDirectoryQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().min(2).max(100).optional(),
  status: z.enum(TeacherStatus).optional(),
});
export type TeacherDirectoryQuery = z.infer<typeof teacherDirectoryQuerySchema>;

export const teacherDirectoryEntrySchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  status: z.enum(TeacherStatus),
  rank: z.enum(TeacherRank).nullable(),
});
export const teacherDirectoryPageSchema = pageSchema(teacherDirectoryEntrySchema);
export type TeacherDirectoryEntry = z.infer<typeof teacherDirectoryEntrySchema>;

// ── The Ustad's own profile (PRD §17) ──────────────────────────────────────

export const ownTeacherProfileSchema = adminTeacherSchema.omit({ userId: true }).extend({
  agreementAcceptedAt: z.iso.datetime().nullable(),
  /** The agreement version to accept while PENDING_AGREEMENT. */
  agreementVersion: z.string(),
  /** Self-editable through `PATCH /me/teacher-profile`. */
  headline: z.string().nullable(),
  bio: z.string().nullable(),
});

export type OwnTeacherProfile = z.infer<typeof ownTeacherProfileSchema>;

export const acceptAgreementSchema = z.strictObject({ acceptAgreement: z.literal(true) });

export const updateOwnProfileSchema = z
  .strictObject({
    acceptingBookings: z.boolean().optional(),
    headline: z.string().trim().max(160).nullable().optional(),
    bio: z.string().trim().max(4000).nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Send at least one field to change.');

export type UpdateOwnProfileBody = z.infer<typeof updateOwnProfileSchema>;

// ── Interviews board (PRD §6, §18) ─────────────────────────────────────────

const instantQuery = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .optional();

export const interviewListQuerySchema = pageQuerySchema.extend({
  status: z.enum(InterviewStatus).optional(),
  interviewerId: z.uuid().optional(),
  /** Interviews scheduled at or after this instant. */
  from: instantQuery,
  /** Interviews scheduled before this instant. */
  to: instantQuery,
});

export type InterviewListQuery = z.infer<typeof interviewListQuerySchema>;

export const adminInterviewSchema = interviewSchema.extend({
  teacherId: z.uuid(),
  applicantName: z.string(),
  applicationStatus: z.enum(ApplicationStatus),
  /** The interviewer's name, or null when the account has none. */
  interviewerName: z.string().nullable(),
});

export const adminInterviewPageSchema = pageSchema(adminInterviewSchema);
export type AdminInterviewView = z.infer<typeof adminInterviewSchema>;

// ── Rate proposals (PRD §6, §9, §17, §40) ──────────────────────────────────

/** The full proposed rates; `null` means the package type is not offered. */
export const proposeRatesSchema = z
  .strictObject({
    hourlyRateMinor: moneyMinorSchema.nullable().optional(),
    monthlyRateMinor: moneyMinorSchema.nullable().optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .refine(
    (body) => (body.hourlyRateMinor ?? null) !== null || (body.monthlyRateMinor ?? null) !== null,
    { path: ['hourlyRateMinor'], message: 'Propose at least one rate.' },
  );

export type ProposeRatesBody = z.infer<typeof proposeRatesSchema>;

export const rateProposalSchema = z.object({
  id: z.uuid(),
  teacherId: z.uuid(),
  hourlyRateMinor: z.int().nullable(),
  monthlyRateMinor: z.int().nullable(),
  currency: z.string(),
  note: z.string().nullable(),
  status: z.enum(ProposalStatus),
  decisionNote: z.string().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const rateProposalPageSchema = pageSchema(rateProposalSchema);
export type RateProposalView = z.infer<typeof rateProposalSchema>;

export const adminRateProposalSchema = rateProposalSchema.extend({
  decidedById: z.uuid().nullable(),
  /** The Ustad and the rates in force now, to compare with the proposal. */
  teacher: z.object({
    displayName: z.string(),
    status: z.enum(TeacherStatus),
    hourlyRateMinor: z.int().nullable(),
    monthlyRateMinor: z.int().nullable(),
    currency: z.string(),
  }),
});

export const adminRateProposalPageSchema = pageSchema(adminRateProposalSchema);
export type AdminRateProposalView = z.infer<typeof adminRateProposalSchema>;

export const rateProposalListQuerySchema = pageQuerySchema.extend({
  status: z.enum(ProposalStatus).optional(),
});

export type RateProposalListQuery = z.infer<typeof rateProposalListQuerySchema>;

export const adminRateProposalListQuerySchema = rateProposalListQuerySchema.extend({
  teacherId: z.uuid().optional(),
});

export type AdminRateProposalListQuery = z.infer<typeof adminRateProposalListQuerySchema>;

export const approveRateProposalSchema = z.strictObject({
  note: z.string().trim().max(1000).optional(),
});

export type ApproveRateProposalBody = z.infer<typeof approveRateProposalSchema>;

/** Read-only interview scoring for reviewers (setting `teachers.interviewScoring`). */
export const interviewScoringViewSchema = z.object({
  /** Percent per criterion; they add up to 100. */
  weights: z.object({
    recitation: z.number(),
    tajweed: z.number(),
    teaching: z.number(),
    communication: z.number(),
    experience: z.number(),
    professionalism: z.number(),
    technical: z.number(),
  }),
  /** Minimum weighted score per rank; below `certified` is not qualified. */
  thresholds: z.object({ certified: z.number(), advanced: z.number(), expert: z.number() }),
});

export type InterviewScoringView = z.infer<typeof interviewScoringViewSchema>;
