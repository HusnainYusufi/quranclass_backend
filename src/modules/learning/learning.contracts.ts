import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import {
  AssessmentResult,
  AssessmentStatus,
  AssignmentStatus,
  CertificateKind,
  CertificateStatus,
  CurriculumStatus,
  LearnerLevel,
  LessonType,
  MistakeKind,
  RevelationPlace,
  SessionStatus,
  Specialization,
} from '../../generated/prisma/enums.js';

const surahNumber = z.int().min(1).max(114);
const ayah = z.int().min(1).max(286);
const shortText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const isoDateString = z.iso.date();

// ── Quran reference ─────────────────────────────────────────────────────────

export const surahSchema = z.object({
  number: z.int(),
  nameArabic: z.string(),
  nameEnglish: z.string(),
  transliteration: z.string(),
  ayahCount: z.int(),
  revelation: z.enum(RevelationPlace),
});
export type SurahView = z.infer<typeof surahSchema>;

export const juzSchema = z.object({
  number: z.int(),
  startSurah: z.int(),
  startAyah: z.int(),
});

// ── Curricula ───────────────────────────────────────────────────────────────

export const lessonSchema = z.object({
  id: z.uuid(),
  sequence: z.int(),
  title: z.string(),
  titleUr: z.string().nullable(),
  objectives: z.string().nullable(),
  content: z.string().nullable(),
  lessonType: z.enum(LessonType),
  surahNumber: z.int().nullable(),
  fromAyah: z.int().nullable(),
  toAyah: z.int().nullable(),
});
export type LessonView = z.infer<typeof lessonSchema>;

export const curriculumSummarySchema = z.object({
  id: z.uuid(),
  specialization: z.enum(Specialization),
  level: z.enum(LearnerLevel),
  title: z.string(),
  titleUr: z.string().nullable(),
  description: z.string().nullable(),
  status: z.enum(CurriculumStatus),
  lessonCount: z.int(),
  publishedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  /**
   * Staff responses only (curriculum.manage or assessments.review). The
   * author also submits; reviewers must be someone else (PRD §13).
   */
  createdById: z.uuid().optional(),
  createdByName: z.string().nullable().optional(),
  /** Who approved or asked for changes last. Staff responses only. */
  reviewedById: z.uuid().nullable().optional(),
  reviewedByName: z.string().nullable().optional(),
});
export type CurriculumSummary = z.infer<typeof curriculumSummarySchema>;

export const curriculumSchema = curriculumSummarySchema.extend({
  lessons: z.array(lessonSchema),
});
export type CurriculumView = z.infer<typeof curriculumSchema>;

export const curriculumPageSchema = pageSchema(curriculumSummarySchema);

export const curriculumListQuerySchema = pageQuerySchema.extend({
  specialization: z.enum(Specialization).optional(),
  level: z.enum(LearnerLevel).optional(),
});
export type CurriculumListQuery = z.infer<typeof curriculumListQuerySchema>;

export const adminCurriculumListQuerySchema = curriculumListQuerySchema.extend({
  status: z.enum(CurriculumStatus).optional(),
});
export type AdminCurriculumListQuery = z.infer<typeof adminCurriculumListQuerySchema>;

export const createCurriculumSchema = z.strictObject({
  specialization: z.enum(Specialization),
  level: z.enum(LearnerLevel),
  title: shortText(160),
  titleUr: optionalText(160),
  description: optionalText(4000),
});
export type CreateCurriculumBody = z.infer<typeof createCurriculumSchema>;

export const updateCurriculumSchema = patchOf(createCurriculumSchema).refine(
  (body) => Object.keys(body).length > 0,
  'Change at least one field.',
);
export type UpdateCurriculumBody = z.infer<typeof updateCurriculumSchema>;

/** Surah and ayah range go together: all three or none. */
const rangeFields = {
  surahNumber: surahNumber.nullish(),
  fromAyah: ayah.nullish(),
  toAyah: ayah.nullish(),
};

function hasCompleteRangeOrNone(body: {
  surahNumber?: number | null;
  fromAyah?: number | null;
  toAyah?: number | null;
}): boolean {
  const given = [body.surahNumber, body.fromAyah, body.toAyah].filter(
    (value) => (value ?? null) !== null,
  ).length;
  return given === 0 || given === 3;
}

const rangeMessage = 'Give surahNumber, fromAyah and toAyah together, or none of them.';

const lessonFields = z.strictObject({
  title: shortText(160),
  titleUr: optionalText(160),
  objectives: optionalText(2000),
  content: optionalText(20_000),
  lessonType: z.enum(LessonType),
  ...rangeFields,
});

export const lessonBodySchema = lessonFields.refine(hasCompleteRangeOrNone, rangeMessage);
export type LessonBody = z.infer<typeof lessonBodySchema>;

export const updateLessonSchema = patchOf(lessonFields).refine(
  (body) => Object.keys(body).length > 0,
  'Change at least one field.',
);
export type UpdateLessonBody = z.infer<typeof updateLessonSchema>;

export const reorderLessonsSchema = z.strictObject({
  lessonIds: z.array(z.uuid()).min(1).max(500),
});

export const reviewNoteSchema = z.strictObject({ note: optionalText(2000) });

// ── Lesson assignments ──────────────────────────────────────────────────────

const assignmentFields = z.strictObject({
  lessonType: z.enum(LessonType),
  lessonId: z.uuid().nullish(),
  juz: z.int().min(1).max(30).nullish(),
  ...rangeFields,
  page: z.int().min(1).max(604).nullish(),
  previousRevision: optionalText(500),
  instructions: optionalText(2000),
});

/** `PUT /classes/:id/lesson`: the lesson for one class. */
export const sessionAssignmentSchema = assignmentFields.refine(
  hasCompleteRangeOrNone,
  rangeMessage,
);
export type SessionAssignmentBody = z.infer<typeof sessionAssignmentSchema>;

/** `POST /students/:id/assignments`: homework not tied to a class. */
export const studentAssignmentSchema = assignmentFields
  .extend({ assignedFor: isoDateString })
  .refine(hasCompleteRangeOrNone, rangeMessage);
export type StudentAssignmentBody = z.infer<typeof studentAssignmentSchema>;

export const updateAssignmentSchema = patchOf(
  assignmentFields.extend({ assignedFor: isoDateString }),
).refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateAssignmentBody = z.infer<typeof updateAssignmentSchema>;

export const assignmentSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid().nullable(),
  studentId: z.uuid(),
  teacherId: z.uuid(),
  lessonId: z.uuid().nullable(),
  lessonTitle: z.string().nullable(),
  lessonType: z.enum(LessonType),
  juz: z.int().nullable(),
  surahNumber: z.int().nullable(),
  surahName: z.string().nullable(),
  fromAyah: z.int().nullable(),
  toAyah: z.int().nullable(),
  page: z.int().nullable(),
  previousRevision: z.string().nullable(),
  instructions: z.string().nullable(),
  assignedFor: z.string(),
  status: z.enum(AssignmentStatus),
  createdAt: z.date(),
});
export type AssignmentView = z.infer<typeof assignmentSchema>;

export const assignmentPageSchema = pageSchema(assignmentSchema);

export const assignmentListQuerySchema = pageQuerySchema.extend({
  status: z.enum(AssignmentStatus).optional(),
});
export type AssignmentListQuery = z.infer<typeof assignmentListQuerySchema>;

// ── Assessments ─────────────────────────────────────────────────────────────

const counter = z.int().min(0).max(500);
const rating = z.int().min(1).max(5).nullish();

export const mistakeSchema = z.strictObject({
  surahNumber,
  ayahNumber: ayah,
  kind: z.enum(MistakeKind),
  note: optionalText(500),
});

const assessmentFields = {
  recitationMistakes: counter.optional(),
  hesitations: counter.optional(),
  tajweedMistakes: counter.optional(),
  teacherPrompts: counter.optional(),
  fluency: rating,
  pronunciation: rating,
  memorizationAccuracy: rating,
  preparation: rating,
  lessonType: z.enum(LessonType).nullish(),
  completedSurah: surahNumber.nullish(),
  completedFromAyah: ayah.nullish(),
  completedToAyah: ayah.nullish(),
  result: z.enum(AssessmentResult).nullish(),
  homework: optionalText(2000),
  nextLesson: optionalText(500),
  notes: optionalText(4000),
  /** Replaces the whole mistake list when given. */
  mistakes: z.array(mistakeSchema).max(300).optional(),
};

function completedRangeOrNone(body: {
  completedSurah?: number | null;
  completedFromAyah?: number | null;
  completedToAyah?: number | null;
}): boolean {
  return hasCompleteRangeOrNone({
    surahNumber: body.completedSurah ?? null,
    fromAyah: body.completedFromAyah ?? null,
    toAyah: body.completedToAyah ?? null,
  });
}

const completedRangeMessage =
  'Give completedSurah, completedFromAyah and completedToAyah together, or none of them.';

export const assessmentBodySchema = z
  .strictObject(assessmentFields)
  .refine(completedRangeOrNone, completedRangeMessage);
export type AssessmentBody = z.infer<typeof assessmentBodySchema>;

export const assessmentCorrectionSchema = z
  .strictObject({ ...assessmentFields, reason: shortText(1000).pipe(z.string().min(3)) })
  .refine(completedRangeOrNone, completedRangeMessage);
export type AssessmentCorrectionBody = z.infer<typeof assessmentCorrectionSchema>;

export const supervisorNotesSchema = z.strictObject({ supervisorNotes: optionalText(4000) });

export const mistakeViewSchema = z.object({
  surahNumber: z.int(),
  ayahNumber: z.int(),
  kind: z.enum(MistakeKind),
  note: z.string().nullable(),
});

export const assessmentSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  assignmentId: z.uuid().nullable(),
  studentId: z.uuid(),
  teacherId: z.uuid(),
  status: z.enum(AssessmentStatus),
  recitationMistakes: z.int(),
  hesitations: z.int(),
  tajweedMistakes: z.int(),
  teacherPrompts: z.int(),
  fluency: z.int().nullable(),
  pronunciation: z.int().nullable(),
  memorizationAccuracy: z.int().nullable(),
  preparation: z.int().nullable(),
  lessonType: z.enum(LessonType).nullable(),
  completedSurah: z.int().nullable(),
  completedFromAyah: z.int().nullable(),
  completedToAyah: z.int().nullable(),
  result: z.enum(AssessmentResult).nullable(),
  homework: z.string().nullable(),
  nextLesson: z.string().nullable(),
  notes: z.string().nullable(),
  /** Present only for staff with assessments.review. */
  supervisorNotes: z.string().nullable().optional(),
  revision: z.int(),
  submittedAt: z.date().nullable(),
  mistakes: z.array(mistakeViewSchema),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type AssessmentView = z.infer<typeof assessmentSchema>;

export const assessmentBriefSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  teacherId: z.uuid(),
  submittedAt: z.date().nullable(),
  lessonType: z.enum(LessonType).nullable(),
  result: z.enum(AssessmentResult).nullable(),
  completedSurah: z.int().nullable(),
  completedFromAyah: z.int().nullable(),
  completedToAyah: z.int().nullable(),
  fluency: z.int().nullable(),
  pronunciation: z.int().nullable(),
  memorizationAccuracy: z.int().nullable(),
  preparation: z.int().nullable(),
  recitationMistakes: z.int(),
  tajweedMistakes: z.int(),
  hesitations: z.int(),
  teacherPrompts: z.int(),
  homework: z.string().nullable(),
  nextLesson: z.string().nullable(),
});
export type AssessmentBrief = z.infer<typeof assessmentBriefSchema>;

export const adminAssessmentListQuerySchema = pageQuerySchema.extend({
  teacherId: z.uuid().optional(),
  studentId: z.uuid().optional(),
  status: z.enum(AssessmentStatus).optional(),
});
export type AdminAssessmentListQuery = z.infer<typeof adminAssessmentListQuerySchema>;

export const assessmentPageSchema = pageSchema(assessmentSchema);

/** Staff view: the assessment plus who taught and who was assessed. */
export const adminAssessmentSchema = assessmentSchema.extend({
  teacherName: z.string().nullable(),
  studentName: z.string().nullable(),
});
export type AdminAssessmentView = z.infer<typeof adminAssessmentSchema>;
export const adminAssessmentPageSchema = pageSchema(adminAssessmentSchema);

// ── The class lesson (what the classroom reader shows) ─────────────────────

export const classLessonSchema = z.object({
  session: z.object({
    id: z.uuid(),
    startsAt: z.date(),
    endsAt: z.date(),
    status: z.enum(SessionStatus),
    teacherId: z.uuid(),
    studentId: z.uuid(),
  }),
  assignment: assignmentSchema.nullable(),
  surah: surahSchema.nullable(),
  /** The learner's last submitted assessments, newest first (homework, next lesson). */
  recentAssessments: z.array(assessmentBriefSchema),
});
export type ClassLessonView = z.infer<typeof classLessonSchema>;

// ── Progress ────────────────────────────────────────────────────────────────

const kindTotalsSchema = z.object({
  ayahs: z.int(),
  surahsComplete: z.int(),
  juzComplete: z.int(),
  juzEquivalent: z.number(),
  percent: z.number(),
});

export const progressSchema = z.object({
  studentId: z.uuid(),
  memorization: kindTotalsSchema,
  revision: kindTotalsSchema,
  nazra: kindTotalsSchema,
  surahs: z.array(
    z.object({
      surah: z.int(),
      transliteration: z.string(),
      nameArabic: z.string(),
      ayahCount: z.int(),
      memorized: z.int(),
      revised: z.int(),
      read: z.int(),
      memorizedRanges: z.array(z.object({ fromAyah: z.int(), toAyah: z.int() })),
    }),
  ),
  assessmentsSubmitted: z.int(),
  averages: z.object({
    fluency: z.number().nullable(),
    pronunciation: z.number().nullable(),
    memorizationAccuracy: z.number().nullable(),
    preparation: z.number().nullable(),
    recitationMistakes: z.number().nullable(),
    tajweedMistakes: z.number().nullable(),
    hesitations: z.number().nullable(),
    teacherPrompts: z.number().nullable(),
  }),
  recentAssessments: z.array(assessmentBriefSchema),
});
export type ProgressView = z.infer<typeof progressSchema>;

// ── Certificates ────────────────────────────────────────────────────────────

export const requestCertificateSchema = z.strictObject({
  studentId: z.uuid(),
  kind: z.enum(CertificateKind),
  title: shortText(160).pipe(z.string().min(3)),
  details: z
    .record(z.string().trim().min(1).max(60), z.union([z.string().trim().max(500), z.number()]))
    .refine((details) => Object.keys(details).length <= 20, 'At most 20 details.')
    .optional(),
});
export type RequestCertificateBody = z.infer<typeof requestCertificateSchema>;

export const approveCertificateSchema = z.strictObject({
  academicAssessment: z.string().trim().min(3).max(2000).optional(),
});
export type ApproveCertificateBody = z.infer<typeof approveCertificateSchema>;

export const certificateReasonSchema = z.strictObject({
  reason: z.string().trim().min(3).max(1000),
});

export const certificateSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  verificationCode: z.string(),
  verifyUrl: z.string(),
  studentId: z.uuid(),
  studentName: z.string(),
  teacherId: z.uuid().nullable(),
  teacherName: z.string().nullable(),
  kind: z.enum(CertificateKind),
  title: z.string(),
  details: z.record(z.string(), z.unknown()).nullable(),
  status: z.enum(CertificateStatus),
  approvedAt: z.date().nullable(),
  issuedAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
  revokeReason: z.string().nullable(),
  /** Why staff rejected the request; null unless REJECTED. */
  rejectionReason: z.string().nullable(),
  createdAt: z.date(),
});
export type CertificateView = z.infer<typeof certificateSchema>;

export const certificatePageSchema = pageSchema(certificateSchema);

export const adminCertificateListQuerySchema = pageQuerySchema.extend({
  status: z.enum(CertificateStatus).optional(),
  studentId: z.uuid().optional(),
});
export type AdminCertificateListQuery = z.infer<typeof adminCertificateListQuerySchema>;

/** Public verification: only what proves the certificate (PRD §15). */
export const certificateVerificationSchema = z.object({
  number: z.string(),
  studentName: z.string(),
  teacherName: z.string().nullable(),
  kind: z.enum(CertificateKind),
  title: z.string(),
  status: z.enum(['ISSUED', 'REVOKED']),
  issuedAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
});
export type CertificateVerification = z.infer<typeof certificateVerificationSchema>;
