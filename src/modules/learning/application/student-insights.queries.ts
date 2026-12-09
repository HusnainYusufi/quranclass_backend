import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import { utcToZoned } from '../../../common/time/zoned.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { StudentsFacade } from '../../students/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { attendanceStats } from '../domain/learner-stats.js';
import { milestones } from '../domain/milestones.js';
import { dueState } from '../domain/revision.js';
import { assignmentInclude, LearningRepository } from '../infrastructure/learning.repository.js';
import type {
  CurriculumProgressView,
  MistakeHistoryQuery,
  MistakeHistoryView,
  StudentOverview,
} from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';
import { toAssessmentBrief, toAssignmentView, toLessonView } from './views.js';

const DEFAULT_TZ = 'Asia/Karachi';

/** Dashboard overview, mistake history and program progress for one learner (PRD §15, §16). */
@Injectable()
export class StudentInsightsQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LearningRepository,
    private readonly access: LearningAccess,
    private readonly classes: ClassesFacade,
    private readonly students: StudentsFacade,
  ) {}

  /** `GET /students/:id/overview`: today's Sabaq, next class, attendance, revision due. */
  async overview(
    actor: Actor,
    studentId: string,
    timeZone: string = DEFAULT_TZ,
    now: Date = new Date(),
  ): Promise<StudentOverview> {
    await this.access.forStudent(actor, studentId);
    const today = utcToZoned(now, timeZone).date;
    const todayDate = new Date(`${today}T00:00:00Z`);
    const [
      todayLesson,
      nextLesson,
      nextClass,
      sessions,
      tracks,
      last,
      openHomework,
      memorized,
      certificates,
      summaries,
    ] = await Promise.all([
      this.prisma.lessonAssignment.findFirst({
        where: { studentId, status: 'ASSIGNED', assignedFor: todayDate },
        include: assignmentInclude,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.lessonAssignment.findFirst({
        where: { studentId, status: 'ASSIGNED', assignedFor: { gt: todayDate } },
        include: assignmentInclude,
        orderBy: [{ assignedFor: 'asc' }, { createdAt: 'asc' }],
      }),
      this.classes.nextSessionFor(studentId, now),
      this.classes.learnerFinishedSessions(studentId),
      this.prisma.revisionTrack.findMany({
        where: { studentId, active: true, nextDueOn: { lte: todayDate } },
        select: { nextDueOn: true },
      }),
      this.repository.recentSubmitted(studentId, 1),
      this.prisma.lessonAssignment.count({
        where: { studentId, status: 'ASSIGNED', sessionId: null },
      }),
      this.prisma.progressRecord.findMany({
        where: { studentId, kind: 'MEMORIZATION' },
        select: { surahNumber: true, fromAyah: true, toAyah: true, recordedAt: true },
      }),
      this.prisma.certificate.findMany({
        where: { studentId, status: 'ISSUED', issuedAt: { not: null } },
        select: { kind: true, issuedAt: true },
      }),
      this.students.findSummaries([studentId]),
    ]);
    const summary = summaries.get(studentId);
    const states = tracks.map((track) =>
      dueState(track.nextDueOn.toISOString().slice(0, 10), today),
    );
    const latest = milestones({
      attended: sessions
        .filter((session) => session.status === 'COMPLETED' || session.status === 'INTERRUPTED')
        .map((session) => session.startsAt),
      memorized: memorized.map((record) => ({
        surah: record.surahNumber,
        fromAyah: record.fromAyah,
        toAyah: record.toAyah,
        recordedAt: record.recordedAt,
      })),
      skillsMastered: [],
      certificates: certificates.map((certificate) => ({
        kind: certificate.kind,
        issuedAt: certificate.issuedAt as Date,
      })),
    })[0];
    const lastAssessment = last[0];
    return {
      studentId,
      student: summary
        ? {
            name: summary.fullName,
            learningObjective: summary.learningObjective,
            currentLevel: summary.currentLevel,
          }
        : null,
      todayLesson: todayLesson ? toAssignmentView(todayLesson) : null,
      nextLesson: nextLesson ? toAssignmentView(nextLesson) : null,
      nextClass: nextClass
        ? {
            id: nextClass.id,
            startsAt: nextClass.startsAt,
            endsAt: nextClass.endsAt,
            status: nextClass.status,
          }
        : null,
      attendance: attendanceStats(sessions),
      revision: {
        overdue: states.filter((state) => state === 'OVERDUE').length,
        dueToday: states.filter((state) => state === 'DUE_TODAY').length,
      },
      latestMilestone: latest ?? null,
      lastAssessment: lastAssessment ? toAssessmentBrief(lastAssessment) : null,
      openHomework,
    };
  }

  /** `GET /students/:id/mistakes`: per-ayah mistake history from submitted assessments. */
  async mistakes(
    actor: Actor,
    studentId: string,
    query: MistakeHistoryQuery,
  ): Promise<Page<MistakeHistoryView>> {
    await this.access.forStudent(actor, studentId);
    const rows = await this.repository.listMistakes(
      {
        assessment: { studentId, status: 'SUBMITTED' },
        ...(query.surah ? { surahNumber: query.surah } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
      },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    return {
      items: page.items.map((row) => ({
        id: row.id,
        sessionId: row.assessment.sessionId,
        surahNumber: row.surahNumber,
        ayahNumber: row.ayahNumber,
        kind: row.kind,
        note: row.note,
        recordedAt: row.assessment.submittedAt ?? row.assessment.createdAt,
      })),
      nextCursor: page.nextCursor,
    };
  }

  /**
   * `GET /students/:id/curriculum-progress`: for each program the learner has
   * lessons from, how many lessons were passed and which comes next (PRD §13).
   */
  async curriculumProgress(actor: Actor, studentId: string): Promise<CurriculumProgressView> {
    await this.access.forStudent(actor, studentId);
    const assignments = await this.prisma.lessonAssignment.findMany({
      where: { studentId, curriculumId: { not: null } },
      select: { curriculumId: true, lessonId: true, status: true, updatedAt: true },
    });
    const curriculumIds = [...new Set(assignments.map((row) => row.curriculumId as string))];
    if (curriculumIds.length === 0) {
      return { items: [] };
    }
    const curricula = await this.prisma.curriculum.findMany({
      where: { id: { in: curriculumIds } },
      include: { lessons: { orderBy: { sequence: 'asc' } } },
    });
    return {
      items: curricula.map((curriculum) => {
        const mine = assignments.filter((row) => row.curriculumId === curriculum.id);
        const passed = new Set(
          mine
            .filter((row) => row.status === 'COMPLETED' && row.lessonId)
            .map((row) => row.lessonId),
        );
        const next = curriculum.lessons.find((lesson) => !passed.has(lesson.id)) ?? null;
        const lastActivity = mine.reduce<Date | null>(
          (latest, row) => (!latest || row.updatedAt > latest ? row.updatedAt : latest),
          null,
        );
        return {
          curriculumId: curriculum.id,
          title: curriculum.title,
          titleUr: curriculum.titleUr,
          specialization: curriculum.specialization,
          level: curriculum.level,
          lessonCount: curriculum.lessons.length,
          passedLessons: curriculum.lessons.filter((lesson) => passed.has(lesson.id)).length,
          nextLesson: next ? toLessonView(next) : null,
          lastActivityAt: lastActivity,
        };
      }),
    };
  }
}
