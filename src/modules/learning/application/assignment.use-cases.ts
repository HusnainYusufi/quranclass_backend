import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import { dateOnly, utcToZoned } from '../../../common/time/zoned.js';
import type { LessonType, Prisma, SessionStatus } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { juzOf, rangeProblem, surah } from '../domain/quran.js';
import { LearningRepository } from '../infrastructure/learning.repository.js';
import type {
  AssignmentListQuery,
  AssignmentView,
  ClassLessonView,
  SessionAssignmentBody,
  StudentAssignmentBody,
  UpdateAssignmentBody,
} from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';
import { toAssessmentBrief, toAssignmentView, toSurahView } from './views.js';

/** A class cannot get a lesson once it was cancelled or moved. */
const CLOSED_SESSION_STATUSES: ReadonlySet<SessionStatus> = new Set(['CANCELLED', 'RESCHEDULED']);

interface AssignmentFields {
  lessonType: LessonType;
  lessonId: string | null;
  curriculumId: string | null;
  juz: number | null;
  surahNumber: number | null;
  fromAyah: number | null;
  toAyah: number | null;
  page: number | null;
  qaidaLesson: number | null;
  qaidaPage: number | null;
  tajweedTopic: string | null;
  previousRevision: string | null;
  instructions: string | null;
}

/** Lesson assignments: what the learner studies, shown in the classroom (PRD §13). */
@Injectable()
export class AssignmentUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LearningRepository,
    private readonly access: LearningAccess,
    private readonly audit: AuditFacade,
  ) {}

  /** `GET /classes/:id/lesson`: the assigned lesson plus recent homework, for both participants. */
  async getClassLesson(actor: Actor, sessionId: string): Promise<ClassLessonView> {
    const { session } = await this.access.forSession(actor, sessionId);
    const [assignment, recent] = await Promise.all([
      this.repository.findAssignmentForSession(sessionId),
      this.repository.recentSubmitted(session.studentId, 3),
    ]);
    const meta = assignment?.surahNumber ? surah(assignment.surahNumber) : null;
    return {
      session: {
        id: session.id,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: session.status,
        teacherId: session.teacherId,
        studentId: session.studentId,
      },
      assignment: assignment ? toAssignmentView(assignment) : null,
      surah: meta ? toSurahView(meta) : null,
      recentAssessments: recent.map(toAssessmentBrief),
    };
  }

  /** `PUT /classes/:id/lesson`: the session's Ustad sets or replaces the lesson. */
  async setForSession(
    actor: Actor,
    sessionId: string,
    body: SessionAssignmentBody,
  ): Promise<ClassLessonView> {
    const { session, role, teacher } = await this.access.forSession(actor, sessionId);
    if (role !== 'USTAD' || !teacher || teacher.status !== 'ACTIVE') {
      throw new ForbiddenError('not-the-ustad', 'Only the Ustad of this class can set its lesson.');
    }
    if (CLOSED_SESSION_STATUSES.has(session.status)) {
      throw new InvalidStateError('class-closed', 'This class was cancelled or moved.', {
        status: session.status,
      });
    }
    const fields = await this.resolveFields(normalize(body));
    const assignedFor = dateOnly(utcToZoned(session.startsAt, teacher.timezone).date);
    await this.prisma.$transaction(async (tx) => {
      const existing = await this.repository.findAssignmentForSession(sessionId, tx);
      if (existing && existing.status !== 'ASSIGNED') {
        throw new InvalidStateError(
          'assignment-closed',
          'This lesson is already completed or cancelled.',
          { status: existing.status },
        );
      }
      const saved = existing
        ? await tx.lessonAssignment.update({ where: { id: existing.id }, data: fields })
        : await tx.lessonAssignment.create({
            data: {
              ...fields,
              sessionId,
              studentId: session.studentId,
              teacherId: session.teacherId,
              assignedFor,
              createdById: actor.userId,
            },
          });
      await this.record(actor, 'lesson_assignment.set', saved.id, tx, { sessionId });
    });
    return this.getClassLesson(actor, sessionId);
  }

  /** Homework not tied to a class, by an Ustad who teaches the learner. */
  async createForStudent(
    actor: Actor,
    studentId: string,
    body: StudentAssignmentBody,
  ): Promise<AssignmentView> {
    const teacher = await this.access.teacherOfStudent(actor, studentId);
    const fields = await this.resolveFields(normalize(body));
    const id = await this.prisma.$transaction(async (tx) => {
      const created = await tx.lessonAssignment.create({
        data: {
          ...fields,
          studentId,
          teacherId: teacher.id,
          assignedFor: dateOnly(body.assignedFor),
          createdById: actor.userId,
        },
      });
      await this.record(actor, 'lesson_assignment.created', created.id, tx, { studentId });
      return created.id;
    });
    return this.view(id);
  }

  async listForStudent(
    actor: Actor,
    studentId: string,
    query: AssignmentListQuery,
  ): Promise<Page<AssignmentView>> {
    await this.access.forStudent(actor, studentId);
    const rows = await this.repository.listAssignments(
      {
        studentId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.kind === 'homework' ? { sessionId: null } : {}),
        ...(query.kind === 'class' ? { sessionId: { not: null } } : {}),
      },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toAssignmentView), nextCursor: page.nextCursor };
  }

  async update(actor: Actor, id: string, body: UpdateAssignmentBody): Promise<AssignmentView> {
    const assignment = await this.ownOpenAssignment(actor, id);
    const merged: AssignmentFields = {
      lessonType: body.lessonType ?? assignment.lessonType,
      lessonId: pick(body.lessonId, assignment.lessonId),
      curriculumId: pick(body.curriculumId, assignment.curriculumId),
      juz: pick(body.juz, assignment.juz),
      surahNumber: pick(body.surahNumber, assignment.surahNumber),
      fromAyah: pick(body.fromAyah, assignment.fromAyah),
      toAyah: pick(body.toAyah, assignment.toAyah),
      page: pick(body.page, assignment.page),
      qaidaLesson: pick(body.qaidaLesson, assignment.qaidaLesson),
      qaidaPage: pick(body.qaidaPage, assignment.qaidaPage),
      tajweedTopic: pick(body.tajweedTopic, assignment.tajweedTopic),
      previousRevision: pick(body.previousRevision, assignment.previousRevision),
      instructions: pick(body.instructions, assignment.instructions),
    };
    // A changed range recomputes the juz unless the caller set one.
    if (body.juz === undefined && body.surahNumber !== undefined) {
      merged.juz = null;
    }
    // A new lesson takes its program from the lesson.
    if (body.lessonId !== undefined && body.curriculumId === undefined) {
      merged.curriculumId = null;
    }
    const fields = await this.resolveFields(merged);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.lessonAssignment.updateMany({
        where: { id, status: 'ASSIGNED' },
        data: {
          ...fields,
          ...(body.assignedFor && !assignment.sessionId
            ? { assignedFor: dateOnly(body.assignedFor) }
            : {}),
        },
      });
      if (count !== 1) {
        throw new ConflictError('assignment-changed', 'The lesson changed meanwhile. Reload it.');
      }
      await this.record(actor, 'lesson_assignment.updated', id, tx);
    });
    return this.view(id);
  }

  async cancel(actor: Actor, id: string): Promise<AssignmentView> {
    await this.ownOpenAssignment(actor, id);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.lessonAssignment.updateMany({
        where: { id, status: 'ASSIGNED' },
        data: { status: 'CANCELLED' },
      });
      if (count !== 1) {
        throw new ConflictError('assignment-changed', 'The lesson changed meanwhile. Reload it.');
      }
      await this.record(actor, 'lesson_assignment.cancelled', id, tx);
    });
    return this.view(id);
  }

  private async ownOpenAssignment(actor: Actor, id: string) {
    const assignment = await this.repository.findAssignment(id);
    const teacher = assignment ? await this.access.activeTeacher(actor).catch(() => null) : null;
    if (!assignment || !teacher || assignment.teacherId !== teacher.id) {
      throw new NotFoundError('assignment-not-found', 'The lesson does not exist.');
    }
    if (assignment.status !== 'ASSIGNED') {
      throw new InvalidStateError(
        'assignment-closed',
        'This lesson is already completed or cancelled.',
        { status: assignment.status },
      );
    }
    return assignment;
  }

  /**
   * Validates references; copies the range and Qaida or Tajweed detail of a
   * curriculum lesson when none is given, and links the lesson's program.
   */
  private async resolveFields(fields: AssignmentFields): Promise<AssignmentFields> {
    const resolved = { ...fields };
    if (resolved.lessonId) {
      const lesson = await this.repository.findLessonWithCurriculum(resolved.lessonId);
      if (!lesson || lesson.curriculum.status !== 'PUBLISHED') {
        throw new InvalidInputError(
          'lesson-not-available',
          'The lesson must belong to a published curriculum.',
        );
      }
      if (resolved.curriculumId && resolved.curriculumId !== lesson.curriculumId) {
        throw new InvalidInputError(
          'lesson-not-in-curriculum',
          'The lesson belongs to a different program.',
        );
      }
      resolved.curriculumId = lesson.curriculumId;
      if (resolved.surahNumber === null && lesson.surahNumber !== null) {
        resolved.surahNumber = lesson.surahNumber;
        resolved.fromAyah = lesson.fromAyah;
        resolved.toAyah = lesson.toAyah;
      }
      resolved.qaidaLesson ??= lesson.qaidaLesson;
      resolved.qaidaPage ??= lesson.qaidaPage;
      resolved.tajweedTopic ??= lesson.tajweedTopic;
    } else if (resolved.curriculumId) {
      const curriculum = await this.repository.findCurriculum(resolved.curriculumId);
      if (!curriculum || curriculum.status !== 'PUBLISHED') {
        throw new InvalidInputError(
          'curriculum-not-available',
          'The program must be a published curriculum.',
        );
      }
    }
    const { surahNumber, fromAyah, toAyah } = resolved;
    if (surahNumber !== null || fromAyah !== null || toAyah !== null) {
      if (surahNumber === null || fromAyah === null || toAyah === null) {
        throw new InvalidInputError(
          'invalid-ayah-range',
          'Give surahNumber, fromAyah and toAyah together, or none of them.',
        );
      }
      const problem = rangeProblem({ surah: surahNumber, fromAyah, toAyah });
      if (problem) {
        throw new InvalidInputError('invalid-ayah-range', problem);
      }
      resolved.juz ??= juzOf(surahNumber, fromAyah);
    }
    return resolved;
  }

  private async view(id: string): Promise<AssignmentView> {
    const assignment = await this.repository.findAssignment(id);
    if (!assignment) {
      throw new NotFoundError('assignment-not-found', 'The lesson does not exist.');
    }
    return toAssignmentView(assignment);
  }

  private record(
    actor: Actor,
    action: string,
    assignmentId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.userId,
        action,
        entityType: 'lesson_assignment',
        entityId: assignmentId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}

function normalize(body: SessionAssignmentBody): AssignmentFields {
  return {
    lessonType: body.lessonType,
    lessonId: body.lessonId ?? null,
    curriculumId: body.curriculumId ?? null,
    juz: body.juz ?? null,
    surahNumber: body.surahNumber ?? null,
    fromAyah: body.fromAyah ?? null,
    toAyah: body.toAyah ?? null,
    page: body.page ?? null,
    qaidaLesson: body.qaidaLesson ?? null,
    qaidaPage: body.qaidaPage ?? null,
    tajweedTopic: body.tajweedTopic ?? null,
    previousRevision: body.previousRevision ?? null,
    instructions: body.instructions ?? null,
  };
}

/** `undefined` keeps the current value; `null` clears it. */
function pick<T>(next: T | null | undefined, current: T | null): T | null {
  return next === undefined ? current : next;
}
