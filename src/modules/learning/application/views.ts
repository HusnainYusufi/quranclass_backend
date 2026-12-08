import type { Assessment, Certificate, Lesson } from '../../../generated/prisma/client.js';
import { surah } from '../domain/quran.js';
import type { SurahData } from '../domain/quran-data.js';
import type {
  AssessmentWithMistakes,
  AssignmentWithLesson,
  CurriculumWithLessons,
} from '../infrastructure/learning.repository.js';
import type {
  AssessmentBrief,
  AssessmentView,
  AssignmentView,
  CertificateView,
  CurriculumSummary,
  CurriculumView,
  LessonView,
  SurahView,
} from '../learning.contracts.js';

export function toSurahView(data: SurahData): SurahView {
  return { ...data };
}

export function toLessonView(lesson: Lesson): LessonView {
  return {
    id: lesson.id,
    sequence: lesson.sequence,
    title: lesson.title,
    titleUr: lesson.titleUr,
    objectives: lesson.objectives,
    content: lesson.content,
    lessonType: lesson.lessonType,
    surahNumber: lesson.surahNumber,
    fromAyah: lesson.fromAyah,
    toAyah: lesson.toAyah,
    qaidaLesson: lesson.qaidaLesson,
    qaidaPage: lesson.qaidaPage,
    exercise: lesson.exercise,
    completionCriteria: lesson.completionCriteria,
    tajweedTopic: lesson.tajweedTopic,
  };
}

type CurriculumRow = Omit<CurriculumWithLessons, 'lessons'>;

export function toCurriculumSummary(
  curriculum: CurriculumRow,
  lessonCount: number,
): CurriculumSummary {
  return {
    id: curriculum.id,
    specialization: curriculum.specialization,
    level: curriculum.level,
    title: curriculum.title,
    titleUr: curriculum.titleUr,
    description: curriculum.description,
    status: curriculum.status,
    lessonCount,
    publishedAt: curriculum.publishedAt,
    createdAt: curriculum.createdAt,
    updatedAt: curriculum.updatedAt,
  };
}

export function toCurriculumView(curriculum: CurriculumWithLessons): CurriculumView {
  return {
    ...toCurriculumSummary(curriculum, curriculum.lessons.length),
    lessons: curriculum.lessons.map(toLessonView),
  };
}

export function toAssignmentView(assignment: AssignmentWithLesson): AssignmentView {
  return {
    id: assignment.id,
    sessionId: assignment.sessionId,
    studentId: assignment.studentId,
    teacherId: assignment.teacherId,
    lessonId: assignment.lessonId,
    lessonTitle: assignment.lesson?.title ?? null,
    lessonSequence: assignment.lesson?.sequence ?? null,
    curriculumId: assignment.curriculumId,
    curriculumTitle: assignment.curriculum?.title ?? null,
    curriculumLessonCount: assignment.curriculum?._count.lessons ?? null,
    lessonType: assignment.lessonType,
    juz: assignment.juz,
    surahNumber: assignment.surahNumber,
    surahName: assignment.surahNumber
      ? (surah(assignment.surahNumber)?.transliteration ?? null)
      : null,
    fromAyah: assignment.fromAyah,
    toAyah: assignment.toAyah,
    page: assignment.page,
    qaidaLesson: assignment.qaidaLesson,
    qaidaPage: assignment.qaidaPage,
    tajweedTopic: assignment.tajweedTopic,
    previousRevision: assignment.previousRevision,
    instructions: assignment.instructions,
    assignedFor: assignment.assignedFor.toISOString().slice(0, 10),
    status: assignment.status,
    createdAt: assignment.createdAt,
  };
}

/**
 * Supervisor notes are included only when `withSupervisorNotes` is true.
 * `correctionDays` gives the Ustad's correction window (setting).
 */
export function toAssessmentView(
  assessment: AssessmentWithMistakes,
  withSupervisorNotes: boolean,
  correctionDays = 14,
): AssessmentView {
  return {
    id: assessment.id,
    sessionId: assessment.sessionId,
    assignmentId: assessment.assignmentId,
    studentId: assessment.studentId,
    teacherId: assessment.teacherId,
    status: assessment.status,
    recitationMistakes: assessment.recitationMistakes,
    hesitations: assessment.hesitations,
    tajweedMistakes: assessment.tajweedMistakes,
    teacherPrompts: assessment.teacherPrompts,
    fluency: assessment.fluency,
    pronunciation: assessment.pronunciation,
    memorizationAccuracy: assessment.memorizationAccuracy,
    preparation: assessment.preparation,
    lessonType: assessment.lessonType,
    completedSurah: assessment.completedSurah,
    completedFromAyah: assessment.completedFromAyah,
    completedToAyah: assessment.completedToAyah,
    qaidaLesson: assessment.qaidaLesson,
    qaidaPage: assessment.qaidaPage,
    exercise: assessment.exercise,
    tajweedTopic: assessment.tajweedTopic,
    result: assessment.result,
    homework: assessment.homework,
    nextLesson: assessment.nextLesson,
    notes: assessment.notes,
    correctableUntil: assessment.submittedAt
      ? new Date(assessment.submittedAt.getTime() + correctionDays * 86_400_000)
      : null,
    ...(withSupervisorNotes ? { supervisorNotes: assessment.supervisorNotes } : {}),
    revision: assessment.revision,
    submittedAt: assessment.submittedAt,
    mistakes: assessment.mistakes.map((mistake) => ({
      surahNumber: mistake.surahNumber,
      ayahNumber: mistake.ayahNumber,
      kind: mistake.kind,
      note: mistake.note,
    })),
    createdAt: assessment.createdAt,
    updatedAt: assessment.updatedAt,
  };
}

export function toAssessmentBrief(assessment: Assessment): AssessmentBrief {
  return {
    id: assessment.id,
    sessionId: assessment.sessionId,
    teacherId: assessment.teacherId,
    submittedAt: assessment.submittedAt,
    lessonType: assessment.lessonType,
    result: assessment.result,
    completedSurah: assessment.completedSurah,
    completedFromAyah: assessment.completedFromAyah,
    completedToAyah: assessment.completedToAyah,
    qaidaLesson: assessment.qaidaLesson,
    tajweedTopic: assessment.tajweedTopic,
    fluency: assessment.fluency,
    pronunciation: assessment.pronunciation,
    memorizationAccuracy: assessment.memorizationAccuracy,
    preparation: assessment.preparation,
    recitationMistakes: assessment.recitationMistakes,
    tajweedMistakes: assessment.tajweedMistakes,
    hesitations: assessment.hesitations,
    teacherPrompts: assessment.teacherPrompts,
    homework: assessment.homework,
    nextLesson: assessment.nextLesson,
  };
}

export function toCertificateView(
  certificate: Certificate,
  names: { studentName: string; teacherName: string | null; approvedByName?: string | null },
  portalUrl: string,
): CertificateView {
  const details =
    certificate.details &&
    typeof certificate.details === 'object' &&
    !Array.isArray(certificate.details)
      ? (certificate.details as Record<string, unknown>)
      : null;
  return {
    id: certificate.id,
    number: certificate.number,
    verificationCode: certificate.verificationCode,
    verifyUrl: `${portalUrl.replace(/\/+$/, '')}/certificates/verify/${certificate.verificationCode}`,
    studentId: certificate.studentId,
    studentName: names.studentName,
    teacherId: certificate.teacherId,
    teacherName: names.teacherName,
    kind: certificate.kind,
    title: certificate.title,
    details,
    status: certificate.status,
    approvedAt: certificate.approvedAt,
    issuedAt: certificate.issuedAt,
    revokedAt: certificate.revokedAt,
    revokeReason: certificate.revokeReason,
    rejectionReason:
      certificate.rejectionReason ??
      (typeof details?.['rejectionReason'] === 'string' ? details['rejectionReason'] : null),
    approvedByName: names.approvedByName ?? null,
    hifzExamId: certificate.hifzExamId,
    createdAt: certificate.createdAt,
  };
}
