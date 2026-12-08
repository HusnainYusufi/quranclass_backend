import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

export const assignmentInclude = {
  lesson: { select: { title: true, sequence: true } },
  curriculum: { select: { title: true, _count: { select: { lessons: true } } } },
} satisfies Prisma.LessonAssignmentInclude;

export type AssignmentWithLesson = Prisma.LessonAssignmentGetPayload<{
  include: typeof assignmentInclude;
}>;

export const assessmentInclude = {
  mistakes: { orderBy: [{ surahNumber: 'asc' }, { ayahNumber: 'asc' }] },
} satisfies Prisma.AssessmentInclude;

export type AssessmentWithMistakes = Prisma.AssessmentGetPayload<{
  include: typeof assessmentInclude;
}>;

export const curriculumInclude = {
  lessons: { orderBy: { sequence: 'asc' } },
} satisfies Prisma.CurriculumInclude;

export type CurriculumWithLessons = Prisma.CurriculumGetPayload<{
  include: typeof curriculumInclude;
}>;

/** Reads shared by the learning use cases. Writes stay in the use cases, inside their transactions. */
@Injectable()
export class LearningRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ── curricula ──
  findCurriculum(id: string, tx: Tx = this.prisma): Promise<CurriculumWithLessons | null> {
    return tx.curriculum.findUnique({ where: { id }, include: curriculumInclude });
  }

  listCurricula(where: Prisma.CurriculumWhereInput, cursor: string | undefined, limit: number) {
    return this.prisma.curriculum.findMany({
      where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
      include: { _count: { select: { lessons: true } } },
      orderBy: { id: 'asc' },
      take: limit + 1,
    });
  }

  findLessonWithCurriculum(id: string, tx: Tx = this.prisma) {
    return tx.lesson.findUnique({
      where: { id },
      include: { curriculum: { select: { status: true } } },
    });
  }

  /** Mistakes recorded for a learner, newest first, with the class they were noted in. */
  listMistakes(where: Prisma.MistakeRecordWhereInput, cursor: string | undefined, limit: number) {
    return this.prisma.mistakeRecord.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      include: { assessment: { select: { sessionId: true, submittedAt: true, createdAt: true } } },
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }

  /** Compare-and-set touch: true while the curriculum is a draft; serializes edits. */
  async lockDraft(curriculumId: string, tx: Tx): Promise<boolean> {
    const { count } = await tx.curriculum.updateMany({
      where: { id: curriculumId, status: 'DRAFT' },
      data: { updatedAt: new Date() },
    });
    return count === 1;
  }

  // ── assignments ──
  findAssignment(id: string, tx: Tx = this.prisma): Promise<AssignmentWithLesson | null> {
    return tx.lessonAssignment.findUnique({ where: { id }, include: assignmentInclude });
  }

  findAssignmentForSession(
    sessionId: string,
    tx: Tx = this.prisma,
  ): Promise<AssignmentWithLesson | null> {
    return tx.lessonAssignment.findUnique({ where: { sessionId }, include: assignmentInclude });
  }

  listAssignments(
    where: Prisma.LessonAssignmentWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<AssignmentWithLesson[]> {
    return this.prisma.lessonAssignment.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      include: assignmentInclude,
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }

  // ── assessments ──
  findAssessmentForSession(
    sessionId: string,
    tx: Tx = this.prisma,
  ): Promise<AssessmentWithMistakes | null> {
    return tx.assessment.findUnique({ where: { sessionId }, include: assessmentInclude });
  }

  findAssessment(id: string): Promise<AssessmentWithMistakes | null> {
    return this.prisma.assessment.findUnique({ where: { id }, include: assessmentInclude });
  }

  listAssessments(
    where: Prisma.AssessmentWhereInput,
    cursor: string | undefined,
    limit: number,
  ): Promise<AssessmentWithMistakes[]> {
    return this.prisma.assessment.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      include: assessmentInclude,
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }

  recentSubmitted(studentId: string, take: number) {
    return this.prisma.assessment.findMany({
      where: { studentId, status: 'SUBMITTED' },
      orderBy: { submittedAt: 'desc' },
      take,
    });
  }

  // ── certificates ──
  findCertificate(id: string) {
    return this.prisma.certificate.findUnique({ where: { id } });
  }

  findCertificateByCode(verificationCode: string) {
    return this.prisma.certificate.findUnique({ where: { verificationCode } });
  }

  listCertificates(where: Prisma.CertificateWhereInput, cursor: string | undefined, limit: number) {
    return this.prisma.certificate.findMany({
      where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
  }
}
