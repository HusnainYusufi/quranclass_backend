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
  HifzExamKind,
  HifzExamStatus,
  LearnerLevel,
  LessonType,
  MistakeKind,
  MushafStatus,
  QuranScript,
  RevelationPlace,
  RevisionCycle,
  RevisionScope,
  SessionStatus,
  SkillStatus,
  SkillTrack,
  Specialization,
} from '../../generated/prisma/enums.js';
import { QAIDA_MAX_LESSON, QAIDA_MAX_PAGE, TAJWEED_TOPICS } from './domain/tajweed.js';

const surahNumber = z.int().min(1).max(114);
const ayah = z.int().min(1).max(286);
const shortText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const isoDateString = z.iso.date();
const qaidaLesson = z.int().min(1).max(QAIDA_MAX_LESSON);
const qaidaPage = z.int().min(1).max(QAIDA_MAX_PAGE);
const tajweedTopic = z.enum(TAJWEED_TOPICS);
/** Qaida and Tajweed detail shared by lessons, assignments and assessments (PRD §13). */
const skillFields = {
  qaidaLesson: qaidaLesson.nullish(),
  qaidaPage: qaidaPage.nullish(),
  tajweedTopic: tajweedTopic.nullish(),
};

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
  qaidaLesson: z.int().nullable(),
  qaidaPage: z.int().nullable(),
  exercise: z.string().nullable(),
  completionCriteria: z.string().nullable(),
  tajweedTopic: z.string().nullable(),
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
  ...skillFields,
  exercise: optionalText(2000),
  completionCriteria: optionalText(2000),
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
  /** The program; taken from the lesson when lessonId is given. */
  curriculumId: z.uuid().nullish(),
  juz: z.int().min(1).max(30).nullish(),
  ...rangeFields,
  page: z.int().min(1).max(604).nullish(),
  ...skillFields,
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
  /** Position of the lesson in its program, and the program's size. */
  lessonSequence: z.int().nullable(),
  curriculumId: z.uuid().nullable(),
  curriculumTitle: z.string().nullable(),
  curriculumLessonCount: z.int().nullable(),
  lessonType: z.enum(LessonType),
  juz: z.int().nullable(),
  surahNumber: z.int().nullable(),
  surahName: z.string().nullable(),
  fromAyah: z.int().nullable(),
  toAyah: z.int().nullable(),
  page: z.int().nullable(),
  qaidaLesson: z.int().nullable(),
  qaidaPage: z.int().nullable(),
  tajweedTopic: z.string().nullable(),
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
  /** Standalone homework only (no class), or class lessons only. */
  kind: z.enum(['homework', 'class']).optional(),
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
  ...skillFields,
  exercise: optionalText(500),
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
  qaidaLesson: z.int().nullable(),
  qaidaPage: z.int().nullable(),
  exercise: z.string().nullable(),
  tajweedTopic: z.string().nullable(),
  result: z.enum(AssessmentResult).nullable(),
  homework: z.string().nullable(),
  nextLesson: z.string().nullable(),
  notes: z.string().nullable(),
  /**
   * Until when the Ustad may correct it (learning.assessmentCorrectionDays);
   * academic supervisors may correct at any time. Null for drafts.
   */
  correctableUntil: z.date().nullable(),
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
  qaidaLesson: z.int().nullable(),
  tajweedTopic: z.string().nullable(),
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

/** One audited correction: the values before it, why, and who made it (PRD §14). */
export const assessmentRevisionSchema = z.object({
  revision: z.int(),
  reason: z.string(),
  editedById: z.uuid(),
  editedByName: z.string().nullable(),
  previous: z.record(z.string(), z.unknown()),
  createdAt: z.date(),
});
export type AssessmentRevisionView = z.infer<typeof assessmentRevisionSchema>;
export const assessmentRevisionListSchema = z.object({ items: z.array(assessmentRevisionSchema) });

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

export const attendanceSchema = z.object({
  attended: z.int(),
  completed: z.int(),
  studentNoShows: z.int(),
  bothAbsent: z.int(),
  ustadNoShows: z.int(),
  /** Basis points (10000 = 100%); null before the first finalized class. */
  attendanceRateBp: z.int().nullable(),
  currentStreak: z.int(),
  longestStreak: z.int(),
});

export const skillSchema = z.object({
  track: z.enum(SkillTrack),
  /** Qaida lesson number, or Tajweed topic key. */
  unit: z.string(),
  status: z.enum(SkillStatus),
  attempts: z.int(),
  lastPractisedAt: z.date(),
  masteredAt: z.date().nullable(),
});

export const trendPointSchema = z.object({
  weekStart: z.string(),
  assessments: z.int(),
  recitationMistakes: z.number().nullable(),
  tajweedMistakes: z.number().nullable(),
  hesitations: z.number().nullable(),
  teacherPrompts: z.number().nullable(),
  uniqueMistakes: z.int(),
});

export const mistakeHotspotSchema = z.object({
  surahNumber: z.int(),
  ayahNumber: z.int(),
  count: z.int(),
  kinds: z.array(z.enum(MistakeKind)),
  lastAt: z.date(),
});

export const milestoneSchema = z.object({
  kind: z.enum([
    'CLASSES_ATTENDED',
    'SURAH_MEMORIZED',
    'JUZ_MEMORIZED',
    'QAIDA_LESSON_MASTERED',
    'TAJWEED_TOPIC_MASTERED',
    'CERTIFICATE_ISSUED',
  ]),
  value: z.int().nullable(),
  label: z.string().nullable(),
  at: z.date(),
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
  attendance: attendanceSchema,
  skills: z.array(skillSchema),
  mistakeTrend: z.array(trendPointSchema),
  mistakeHotspots: z.array(mistakeHotspotSchema),
  milestones: z.array(milestoneSchema),
});
export type ProgressView = z.infer<typeof progressSchema>;

/** One recorded ayah-level mistake, with the class it was noted in (PRD §14, §15). */
export const mistakeHistorySchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  surahNumber: z.int(),
  ayahNumber: z.int(),
  kind: z.enum(MistakeKind),
  note: z.string().nullable(),
  recordedAt: z.date(),
});
export const mistakeHistoryPageSchema = pageSchema(mistakeHistorySchema);
export const mistakeHistoryQuerySchema = pageQuerySchema.extend({
  surah: z.coerce.number().int().min(1).max(114).optional(),
  kind: z.enum(MistakeKind).optional(),
});
export type MistakeHistoryQuery = z.infer<typeof mistakeHistoryQuerySchema>;
export type MistakeHistoryView = z.infer<typeof mistakeHistorySchema>;

/** `GET /students/:id/overview`: what a dashboard card needs for one learner. */
export const studentOverviewSchema = z.object({
  studentId: z.uuid(),
  student: z
    .object({
      name: z.string(),
      learningObjective: z.enum(Specialization),
      currentLevel: z.enum(LearnerLevel),
    })
    .nullable(),
  /** Today's lesson (Sabaq) when one is set for today, else the next open one. */
  todayLesson: assignmentSchema.nullable(),
  nextLesson: assignmentSchema.nullable(),
  nextClass: z
    .object({ id: z.uuid(), startsAt: z.date(), endsAt: z.date(), status: z.enum(SessionStatus) })
    .nullable(),
  attendance: attendanceSchema,
  revision: z.object({ overdue: z.int(), dueToday: z.int() }),
  latestMilestone: milestoneSchema.nullable(),
  lastAssessment: assessmentBriefSchema.nullable(),
  openHomework: z.int(),
});
export type StudentOverview = z.infer<typeof studentOverviewSchema>;

// ── Revision schedule ──────────────────────────────────────────────────────

export const revisionTrackSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  scope: z.enum(RevisionScope),
  reference: z.int(),
  /** Surah transliteration or "Juz n". */
  label: z.string(),
  cycle: z.enum(RevisionCycle),
  intervalDays: z.int(),
  lastRevisedAt: z.date().nullable(),
  nextDueOn: z.string(),
  dueState: z.enum(['OVERDUE', 'DUE_TODAY', 'UPCOMING']),
  daysOverdue: z.int(),
  active: z.boolean(),
});
export type RevisionTrackView = z.infer<typeof revisionTrackSchema>;

export const revisionViewSchema = z.object({
  studentId: z.uuid(),
  today: z.string(),
  tracks: z.array(revisionTrackSchema),
  /** When each Surah and Juz was last revised (passed revision lessons). */
  lastRevisedSurahs: z.array(z.object({ surah: z.int(), label: z.string(), at: z.date() })),
  lastRevisedJuz: z.array(z.object({ juz: z.int(), at: z.date() })),
});
export type RevisionView = z.infer<typeof revisionViewSchema>;

const tzQuery = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone.')
  .optional();
export const revisionQuerySchema = z.object({ tz: tzQuery });

export const createRevisionTrackSchema = z
  .strictObject({
    scope: z.enum(RevisionScope),
    reference: z.int().min(1).max(114),
    cycle: z.enum(RevisionCycle),
    intervalDays: z.int().min(1).max(365).optional(),
    /** First due date; today when omitted. */
    nextDueOn: isoDateString.optional(),
  })
  .refine((body) => body.scope === 'SURAH' || body.reference <= 30, {
    message: 'A Juz is between 1 and 30.',
    path: ['reference'],
  });
export type CreateRevisionTrackBody = z.infer<typeof createRevisionTrackSchema>;

export const updateRevisionTrackSchema = z
  .strictObject({
    intervalDays: z.int().min(1).max(365).optional(),
    nextDueOn: isoDateString.optional(),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateRevisionTrackBody = z.infer<typeof updateRevisionTrackSchema>;

/** Overdue and due-today revision across an Ustad's learners. */
export const revisionDueSchema = z.object({
  today: z.string(),
  items: z.array(revisionTrackSchema.extend({ studentName: z.string() })),
});

// ── Placement ──────────────────────────────────────────────────────────────

export const createPlacementSchema = z.strictObject({
  specialization: z.enum(Specialization),
  level: z.enum(LearnerLevel),
  sessionId: z.uuid().nullish(),
  startingPoint: optionalText(200),
  qaidaLesson: qaidaLesson.nullish(),
  surahNumber: surahNumber.nullish(),
  fromAyah: ayah.nullish(),
  recommendedCurriculumId: z.uuid().nullish(),
  notes: optionalText(2000),
});
export type CreatePlacementBody = z.infer<typeof createPlacementSchema>;

export const placementSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  sessionId: z.uuid().nullable(),
  assessedById: z.uuid(),
  assessedByName: z.string().nullable(),
  teacherId: z.uuid().nullable(),
  specialization: z.enum(Specialization),
  level: z.enum(LearnerLevel),
  startingPoint: z.string().nullable(),
  qaidaLesson: z.int().nullable(),
  surahNumber: z.int().nullable(),
  fromAyah: z.int().nullable(),
  recommendedCurriculumId: z.uuid().nullable(),
  recommendedCurriculumTitle: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.date(),
});
export type PlacementView = z.infer<typeof placementSchema>;
export const placementListSchema = z.object({ items: z.array(placementSchema) });

// ── Curriculum progress ────────────────────────────────────────────────────

export const curriculumProgressSchema = z.object({
  items: z.array(
    z.object({
      curriculumId: z.uuid(),
      title: z.string(),
      titleUr: z.string().nullable(),
      specialization: z.enum(Specialization),
      level: z.enum(LearnerLevel),
      lessonCount: z.int(),
      passedLessons: z.int(),
      /** The first lesson in sequence not yet passed; null when all are passed. */
      nextLesson: lessonSchema.nullable(),
      lastActivityAt: z.date().nullable(),
    }),
  ),
});
export type CurriculumProgressView = z.infer<typeof curriculumProgressSchema>;

// ── Hifz completion exams ──────────────────────────────────────────────────

export const scheduleHifzExamSchema = z.strictObject({
  studentId: z.uuid(),
  kind: z.enum(HifzExamKind),
  /** Juz to examine; ignored for COMPLETE (all 30). */
  juz: z.array(z.int().min(1).max(30)).min(1).max(30).optional(),
  scheduledFor: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  examinerId: z.uuid(),
  notes: optionalText(2000),
});
export type ScheduleHifzExamBody = z.infer<typeof scheduleHifzExamSchema>;

export const juzResultSchema = z.strictObject({
  juz: z.int().min(1).max(30),
  score: z.int().min(0).max(100),
  mistakes: z.int().min(0).max(1000),
  passed: z.boolean(),
  note: optionalText(500),
});

export const recordHifzResultsSchema = z.strictObject({
  results: z.array(juzResultSchema).min(1).max(30),
  notes: optionalText(4000),
});
export type RecordHifzResultsBody = z.infer<typeof recordHifzResultsSchema>;

export const hifzExamSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  studentName: z.string().nullable(),
  kind: z.enum(HifzExamKind),
  juz: z.array(z.int()),
  scheduledFor: z.date(),
  examinerId: z.uuid(),
  examinerName: z.string().nullable(),
  status: z.enum(HifzExamStatus),
  results: z.array(
    z.object({
      juz: z.int(),
      score: z.int(),
      mistakes: z.int(),
      passed: z.boolean(),
      note: z.string().nullable().optional(),
    }),
  ),
  /** Memorization recorded per Juz (percent); live until decided, then frozen. */
  coverage: z.array(z.object({ juz: z.int(), percent: z.number() })),
  notes: z.string().nullable(),
  decidedAt: z.date().nullable(),
  decidedByName: z.string().nullable(),
  certificateIds: z.array(z.uuid()),
  createdAt: z.date(),
});
export type HifzExamView = z.infer<typeof hifzExamSchema>;
export const hifzExamPageSchema = pageSchema(hifzExamSchema);
export const hifzExamListQuerySchema = pageQuerySchema.extend({
  studentId: z.uuid().optional(),
  status: z.enum(HifzExamStatus).optional(),
});
export type HifzExamListQuery = z.infer<typeof hifzExamListQuerySchema>;

// ── Quran reader (licensed text only) ──────────────────────────────────────

export const mushafEditionSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  nameUr: z.string().nullable(),
  script: z.enum(QuranScript),
  linesPerPage: z.int().nullable(),
  pageCount: z.int(),
  sourceName: z.string(),
  licence: z.string(),
  status: z.enum(MushafStatus),
  verifiedAt: z.date().nullable(),
  ayahCount: z.int(),
});
export type MushafEditionView = z.infer<typeof mushafEditionSchema>;
export const mushafEditionListSchema = z.object({ items: z.array(mushafEditionSchema) });

export const mushafPageSchema = z.object({
  edition: z.string(),
  page: z.int(),
  pageCount: z.int(),
  ayahs: z.array(
    z.object({
      surah: z.int(),
      ayah: z.int(),
      text: z.string(),
      juz: z.int(),
      hizb: z.int().nullable(),
    }),
  ),
});
export type MushafPageView = z.infer<typeof mushafPageSchema>;

export const createBookmarkSchema = z.strictObject({
  surahNumber,
  ayahNumber: ayah,
  label: optionalText(120),
});
export type CreateBookmarkBody = z.infer<typeof createBookmarkSchema>;

export const bookmarkSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  surahNumber: z.int(),
  surahName: z.string(),
  ayahNumber: z.int(),
  label: z.string().nullable(),
  createdAt: z.date(),
});
export type BookmarkView = z.infer<typeof bookmarkSchema>;
export const bookmarkListSchema = z.object({ items: z.array(bookmarkSchema) });

export const verifyEditionSchema = z.strictObject({ notes: optionalText(2000) });

// ── Certificates ────────────────────────────────────────────────────────────

export const requestCertificateSchema = z.strictObject({
  studentId: z.uuid(),
  kind: z.enum(CertificateKind),
  /** Required for Hifz certificates: the learner's passed Hifz exam. */
  hifzExamId: z.uuid().nullish(),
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
  /** The academic authority who approved it. */
  approvedByName: z.string().nullable(),
  hifzExamId: z.uuid().nullable(),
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
  /** The academic authority who approved it. */
  approvedByName: z.string().nullable(),
});
export type CertificateVerification = z.infer<typeof certificateVerificationSchema>;
