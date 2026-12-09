import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import {
  AgeGroup,
  ChangeRequestKind,
  FileStatus,
  Gender,
  InterviewMode,
  InterviewStatus,
  ProposalStatus,
  QualificationType,
  RankSource,
  Specialization,
  TeacherRank,
  TeacherStatus,
} from '../../generated/prisma/enums.js';
import { adminTeacherSchema, languageSchema } from './teachers.contracts.js';

/**
 * Contracts for the approved Ustad's lifecycle (PRD §6, §17, §20, §28):
 * safeguarding suspension, rank re-evaluation, change requests and the
 * in-platform interview room.
 */

const unique = <T>(values: T[]): T[] => [...new Set(values)];
const reasonSchema = z.string().trim().min(3).max(1000);
const noteSchema = z.string().trim().max(1000).optional();

// ── Staff: one Ustad, rank and safeguarding (PRD §6, §17, §20) ─────────────

export const rankRecordSchema = z.object({
  id: z.uuid(),
  rank: z.enum(TeacherRank),
  /** Weighted score × 100 when the rank came from a scored evaluation. */
  scoreHundredths: z.int().nullable(),
  source: z.enum(RankSource),
  reason: z.string().nullable(),
  assignedById: z.uuid(),
  assignedByName: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export type RankRecordView = z.infer<typeof rankRecordSchema>;

export const adminTeacherDetailSchema = adminTeacherSchema.extend({
  headline: z.string().nullable(),
  bio: z.string().nullable(),
  yearsExperience: z.int(),
  languages: z.array(z.string()),
  specializations: z.array(z.enum(Specialization)),
  ageGroups: z.array(z.enum(AgeGroup)),
  credentials: z.array(z.enum(QualificationType)),
  timezone: z.string(),
  agreementAcceptedAt: z.iso.datetime().nullable(),
  ratingAverage: z.number().nullable(),
  ratingCount: z.int(),
  completedClasses: z.int(),
  activeStudents: z.int(),
  rankHistory: z.array(rankRecordSchema),
  pendingRateProposals: z.int(),
  pendingChangeRequests: z.int(),
});

export type AdminTeacherDetailView = z.infer<typeof adminTeacherDetailSchema>;

const publicRankSchema = z.enum(['CERTIFIED', 'ADVANCED', 'EXPERT']);

/** `POST /admin/teachers/:id/rank`: a new rank with a reason, kept in history. */
export const rerankTeacherSchema = z.strictObject({
  rank: publicRankSchema,
  reason: reasonSchema,
  /** QUALITY_REVIEW after an evaluation of classes and feedback; ADMIN_OVERRIDE to correct. */
  source: z.enum(['QUALITY_REVIEW', 'ADMIN_OVERRIDE']).default('QUALITY_REVIEW'),
  /** Optional evaluation score, 0–100 with two decimals. */
  score: z.number().min(0).max(100).optional(),
});

export type RerankTeacherBody = z.infer<typeof rerankTeacherSchema>;

/** Emergency suspension pending investigation (PRD §20, §28): contact stops at once. */
export const safeguardingSuspendSchema = z.strictObject({ reason: reasonSchema });

// ── Change requests (PRD §6, §17) ──────────────────────────────────────────

export const profileDetailsChangeSchema = z
  .strictObject({
    displayName: z.string().trim().min(2).max(120).optional(),
    languages: z.array(languageSchema).min(1).max(10).transform(unique).optional(),
    specializations: z.array(z.enum(Specialization)).min(1).transform(unique).optional(),
    ageGroups: z.array(z.enum(AgeGroup)).min(1).transform(unique).optional(),
    yearsExperience: z.int().min(0).max(80).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Change at least one detail.');

export type ProfileDetailsChange = z.infer<typeof profileDetailsChangeSchema>;

export const qualificationChangeSchema = z.strictObject({
  type: z.enum(QualificationType),
  title: z.string().trim().min(2).max(200),
  institution: z.string().trim().min(2).max(200).optional(),
  year: z.int().min(1950).max(2100).optional(),
});

export type QualificationChange = z.infer<typeof qualificationChangeSchema>;

export const IDENTITY_DOCUMENT_TYPES = ['CNIC_FRONT', 'CNIC_BACK', 'OTHER'] as const;

export const createChangeRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('PROFILE_DETAILS'),
    details: profileDetailsChangeSchema,
    note: noteSchema,
  }),
  z.strictObject({
    kind: z.literal('QUALIFICATION'),
    qualification: qualificationChangeSchema,
    /** The certificate, uploaded with purpose TEACHER_DOCUMENT. */
    fileId: z.uuid().optional(),
    note: noteSchema,
  }),
  z.strictObject({ kind: z.literal('PHOTO'), fileId: z.uuid(), note: noteSchema }),
  z.strictObject({ kind: z.literal('INTRO_VIDEO'), fileId: z.uuid(), note: noteSchema }),
  z.strictObject({
    kind: z.literal('IDENTITY_DOCUMENTS'),
    documents: z
      .array(z.strictObject({ type: z.enum(IDENTITY_DOCUMENT_TYPES), fileId: z.uuid() }))
      .min(1)
      .max(3)
      .refine(
        (documents) => new Set(documents.map((d) => d.fileId)).size === documents.length,
        'Attach each file once.',
      ),
    note: noteSchema,
  }),
]);

export type CreateChangeRequestBody = z.infer<typeof createChangeRequestSchema>;

/** What the request proposes, as stored. Unknown keys are not returned. */
export const changePayloadSchema = z.object({
  details: z
    .object({
      displayName: z.string().optional(),
      languages: z.array(z.string()).optional(),
      specializations: z.array(z.enum(Specialization)).optional(),
      ageGroups: z.array(z.enum(AgeGroup)).optional(),
      yearsExperience: z.int().optional(),
    })
    .optional(),
  qualification: z
    .object({
      type: z.enum(QualificationType),
      title: z.string(),
      institution: z.string().optional(),
      year: z.int().optional(),
    })
    .optional(),
  documents: z
    .array(z.object({ type: z.enum(IDENTITY_DOCUMENT_TYPES), fileId: z.uuid() }))
    .optional(),
});

export type ChangePayload = z.infer<typeof changePayloadSchema>;

const changeFileSchema = z.object({
  id: z.uuid(),
  status: z.enum(FileStatus),
  contentType: z.string(),
  originalName: z.string().nullable(),
  sizeBytes: z.int(),
});

export const changeRequestSchema = z.object({
  id: z.uuid(),
  teacherId: z.uuid(),
  kind: z.enum(ChangeRequestKind),
  payload: changePayloadSchema,
  files: z.array(changeFileSchema),
  note: z.string().nullable(),
  status: z.enum(ProposalStatus),
  decisionNote: z.string().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export type ChangeRequestView = z.infer<typeof changeRequestSchema>;
export const changeRequestPageSchema = pageSchema(changeRequestSchema);

export const adminChangeRequestSchema = changeRequestSchema.extend({
  decidedById: z.uuid().nullable(),
  /** The Ustad, with today's values to compare with the proposal. */
  teacher: z.object({
    displayName: z.string(),
    status: z.enum(TeacherStatus),
    gender: z.enum(Gender),
    languages: z.array(z.string()),
    specializations: z.array(z.enum(Specialization)),
    ageGroups: z.array(z.enum(AgeGroup)),
    yearsExperience: z.int(),
    hasPhoto: z.boolean(),
    hasIntroVideo: z.boolean(),
  }),
});

export type AdminChangeRequestView = z.infer<typeof adminChangeRequestSchema>;
export const adminChangeRequestPageSchema = pageSchema(adminChangeRequestSchema);

export const changeRequestListQuerySchema = pageQuerySchema.extend({
  status: z.enum(ProposalStatus).optional(),
});
export type ChangeRequestListQuery = z.infer<typeof changeRequestListQuerySchema>;

export const adminChangeRequestListQuerySchema = changeRequestListQuerySchema.extend({
  teacherId: z.uuid().optional(),
  kind: z.enum(ChangeRequestKind).optional(),
});
export type AdminChangeRequestListQuery = z.infer<typeof adminChangeRequestListQuerySchema>;

export const decideChangeRequestSchema = z.strictObject({ note: noteSchema });
export const rejectChangeRequestSchema = z.strictObject({ reason: reasonSchema });

export const fileUrlSchema = z.object({ url: z.url(), expiresAt: z.iso.datetime() });

// ── In-platform interview room (PRD §6) ────────────────────────────────────

export const interviewRoleSchema = z.enum(['APPLICANT', 'INTERVIEWER', 'STAFF']);
export type InterviewRole = z.infer<typeof interviewRoleSchema>;

export const interviewRoomSchema = z.object({
  id: z.uuid(),
  applicationId: z.uuid(),
  applicantName: z.string(),
  interviewerName: z.string().nullable(),
  scheduledAt: z.iso.datetime(),
  durationMinutes: z.int(),
  mode: z.enum(InterviewMode),
  meetingUrl: z.string().nullable(),
  location: z.string().nullable(),
  status: z.enum(InterviewStatus),
  role: interviewRoleSchema,
  opensAt: z.iso.datetime(),
  closesAt: z.iso.datetime(),
});

export type InterviewRoomView = z.infer<typeof interviewRoomSchema>;

export const interviewJoinTokenSchema = z.object({
  url: z.string(),
  token: z.string(),
  room: z.string(),
  identity: z.string(),
  role: interviewRoleSchema,
  expiresAt: z.iso.datetime(),
});

export type InterviewJoinTokenView = z.infer<typeof interviewJoinTokenSchema>;

/** `POST /admin/interviews/:id/no-show`: the applicant did not come. */
export const interviewNoShowSchema = z.strictObject({ note: noteSchema });
