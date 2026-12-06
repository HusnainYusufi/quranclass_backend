import { Injectable } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import {
  DRAFTABLE_SESSION_STATUSES,
  missingForSubmission,
  SUBMITTABLE_SESSION_STATUSES,
} from '../domain/assessment-policy.js';
import { progressKindFor } from '../domain/progress.js';
import { rangeProblem } from '../domain/quran.js';
import {
  type AssessmentWithMistakes,
  LearningRepository,
} from '../infrastructure/learning.repository.js';
import type {
  AdminAssessmentListQuery,
  AdminAssessmentView,
  AssessmentBody,
  AssessmentCorrectionBody,
  AssessmentView,
} from '../learning.contracts.js';
import { classNotFound, LearningAccess, type SessionAccess } from './learning-access.js';
import { LearningNames } from './learning-names.js';
import { toAssessmentView } from './views.js';
import { publishedStatus } from '../domain/assessment-status.js';

/** Fields copied into an AssessmentRevision before a correction. */
const REVISABLE_FIELDS = [
  'recitationMistakes',
  'hesitations',
  'tajweedMistakes',
  'teacherPrompts',
  'fluency',
  'pronunciation',
  'memorizationAccuracy',
  'preparation',
  'lessonType',
  'completedSurah',
  'completedFromAyah',
  'completedToAyah',
  'result',
  'homework',
  'nextLesson',
  'notes',
] as const;

/** Structured assessment of a class by its Ustad (PRD §14). */
@Injectable()
export class AssessmentUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LearningRepository,
    private readonly access: LearningAccess,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly names: LearningNames,
  ) {}

  /** Ustad, learner or guardian (submitted only) and reading staff. */
  async get(actor: Actor, sessionId: string): Promise<AssessmentView> {
    const access = await this.access.forSession(actor, sessionId);
    const assessment = await this.repository.findAssessmentForSession(sessionId);
    if (!assessment || (access.role === 'LEARNER' && assessment.status !== 'SUBMITTED')) {
      throw assessmentNotFound();
    }
    return toAssessmentView(assessment, this.seesSupervisorNotes(actor));
  }

  /** `PUT /classes/:id/assessment`: create or update the draft. */
  async saveDraft(actor: Actor, sessionId: string, body: AssessmentBody): Promise<AssessmentView> {
    const access = await this.asUstad(actor, sessionId);
    if (!DRAFTABLE_SESSION_STATUSES.has(access.session.status)) {
      throw new InvalidStateError('class-not-assessable', 'This class cannot be assessed.', {
        status: access.session.status,
      });
    }
    validateReferences(body);
    await this.prisma.$transaction((tx) => this.writeDraft(access, body, tx));
    return this.reload(actor, sessionId);
  }

  /**
   * Saves the given fields, then submits (PRD §27: POST /classes/:id/assessment).
   * The class must have taken place.
   */
  async submit(
    actor: Actor,
    sessionId: string,
    body: AssessmentBody | undefined,
  ): Promise<AssessmentView> {
    const access = await this.asUstad(actor, sessionId);
    if (!SUBMITTABLE_SESSION_STATUSES.has(access.session.status)) {
      throw new InvalidStateError(
        'class-not-finished',
        'An assessment can be submitted once the class has taken place.',
        { status: access.session.status },
      );
    }
    if (body) {
      validateReferences(body);
    }
    await this.prisma.$transaction(async (tx) => {
      const draft = await this.writeDraft(access, body ?? {}, tx);
      const missing = missingForSubmission({
        result: draft.result,
        lessonType: draft.lessonType,
        hasCompletedRange: draft.completedSurah !== null,
      });
      if (missing.length > 0) {
        throw new InvalidInputError('assessment-incomplete', 'Complete the assessment first.', {
          missing,
        });
      }
      const now = new Date();
      const { count } = await tx.assessment.updateMany({
        where: { id: draft.id, status: 'DRAFT' },
        data: { status: 'SUBMITTED', submittedAt: now },
      });
      if (count !== 1) {
        throw changedMeanwhile();
      }
      await this.writeProgress(draft, tx);
      if (draft.assignmentId && draft.result === 'PASSED') {
        await tx.lessonAssignment.updateMany({
          where: { id: draft.assignmentId, status: 'ASSIGNED' },
          data: { status: 'COMPLETED' },
        });
      }
      await this.record(actor, 'assessment.submitted', draft.id, tx, {
        sessionId,
        result: draft.result,
      });
      await this.events.publish(tx, 'assessment.submitted', {
        assessmentId: draft.id,
        sessionId,
        studentId: draft.studentId,
        teacherId: draft.teacherId,
      });
      await this.events.publish(tx, 'assessment.status_changed', {
        assessmentId: draft.id,
        sessionId,
        status: publishedStatus({ status: 'SUBMITTED', supervisorNotes: draft.supervisorNotes }),
      });
    });
    return this.reload(actor, sessionId);
  }

  /**
   * Corrects a submitted assessment. Keeps the previous values in an
   * audited revision; learners never edit (PRD §14).
   */
  async correct(
    actor: Actor,
    sessionId: string,
    body: AssessmentCorrectionBody,
  ): Promise<AssessmentView> {
    const access = await this.access.forSession(actor, sessionId);
    const reviewer = this.access.hasStaff(actor, Permission.AssessmentsReview);
    if (access.role !== 'USTAD' && !reviewer) {
      throw new ForbiddenError(
        'not-the-ustad',
        'Only the Ustad of this class or an academic supervisor can correct it.',
      );
    }
    const { reason, mistakes, ...fields } = body;
    validateReferences(body);
    const assessment = await this.repository.findAssessmentForSession(sessionId);
    if (!assessment) {
      throw assessmentNotFound();
    }
    if (assessment.status !== 'SUBMITTED') {
      throw new InvalidStateError(
        'assessment-not-submitted',
        'Edit the draft instead; corrections apply to submitted assessments.',
      );
    }
    const next = { ...assessment, ...stripUndefined(fields) };
    const missing = missingForSubmission({
      result: next.result,
      lessonType: next.lessonType,
      hasCompletedRange: next.completedSurah !== null,
    });
    if (missing.length > 0) {
      throw new InvalidInputError(
        'assessment-incomplete',
        'The corrected assessment is incomplete.',
        {
          missing,
        },
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.assessment.updateMany({
        where: { id: assessment.id, revision: assessment.revision, status: 'SUBMITTED' },
        data: { ...stripUndefined(fields), revision: assessment.revision + 1 },
      });
      if (count !== 1) {
        throw changedMeanwhile();
      }
      await tx.assessmentRevision.create({
        data: {
          assessmentId: assessment.id,
          revision: assessment.revision + 1,
          previous: snapshot(assessment),
          reason,
          editedById: actor.userId,
        },
      });
      if (mistakes) {
        await replaceMistakes(tx, assessment.id, mistakes);
      }
      const updated = await tx.assessment.findUniqueOrThrow({ where: { id: assessment.id } });
      await tx.progressRecord.deleteMany({ where: { assessmentId: assessment.id } });
      await this.writeProgress(updated, tx);
      await this.record(actor, 'assessment.corrected', assessment.id, tx, {
        sessionId,
        revision: assessment.revision + 1,
        reason,
      });
    });
    return this.reload(actor, sessionId);
  }

  /** Private notes of an academic supervisor (assessments.review only). */
  async setSupervisorNotes(
    actor: Actor,
    sessionId: string,
    supervisorNotes: string | null,
  ): Promise<AssessmentView> {
    const assessment = await this.repository.findAssessmentForSession(sessionId);
    if (!assessment) {
      throw assessmentNotFound();
    }
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessment.update({
        where: { id: assessment.id },
        data: { supervisorNotes },
      });
      await this.record(actor, 'assessment.supervisor_notes_set', assessment.id, tx, { sessionId });
      // Clearing notes does not reopen the review: the read model only moves forward.
      if (publishedStatus(updated) === 'REVIEWED') {
        await this.events.publish(tx, 'assessment.status_changed', {
          assessmentId: assessment.id,
          sessionId,
          status: 'REVIEWED',
        });
      }
    });
    return toAssessmentView(
      (await this.repository.findAssessmentForSession(sessionId)) ?? assessment,
      true,
    );
  }

  async adminList(query: AdminAssessmentListQuery): Promise<Page<AdminAssessmentView>> {
    const rows = await this.repository.listAssessments(
      {
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    const names = await this.names.parties(page.items);
    return {
      items: page.items.map((row) => ({
        ...toAssessmentView(row, true),
        teacherName: names.teachers.get(row.teacherId) ?? null,
        studentName: names.students.get(row.studentId) ?? null,
      })),
      nextCursor: page.nextCursor,
    };
  }

  async adminGet(id: string): Promise<AdminAssessmentView> {
    const assessment = await this.repository.findAssessment(id);
    if (!assessment) {
      throw assessmentNotFound();
    }
    const names = await this.names.parties([assessment]);
    return {
      ...toAssessmentView(assessment, true),
      teacherName: names.teachers.get(assessment.teacherId) ?? null,
      studentName: names.students.get(assessment.studentId) ?? null,
    };
  }

  private async asUstad(actor: Actor, sessionId: string): Promise<SessionAccess> {
    const access = await this.access.forSession(actor, sessionId);
    if (access.role !== 'USTAD' || access.teacher?.status !== 'ACTIVE') {
      if (access.role === 'LEARNER') {
        throw classNotFound();
      }
      throw new ForbiddenError('not-the-ustad', 'Only the Ustad of this class can assess it.');
    }
    return access;
  }

  /** Creates or updates the draft in `tx`; refuses once submitted. */
  private async writeDraft(access: SessionAccess, body: AssessmentBody, tx: Tx) {
    const { mistakes, ...fields } = body;
    const data = stripUndefined(fields);
    const existing = await tx.assessment.findUnique({ where: { sessionId: access.session.id } });
    if (existing && existing.status !== 'DRAFT') {
      throw new InvalidStateError(
        'assessment-submitted',
        'This assessment is submitted. Send a correction with a reason instead.',
      );
    }
    let saved;
    if (existing) {
      const { count } = await tx.assessment.updateMany({
        where: { id: existing.id, status: 'DRAFT' },
        data,
      });
      if (count !== 1) {
        throw changedMeanwhile();
      }
      saved = await tx.assessment.findUniqueOrThrow({ where: { id: existing.id } });
    } else {
      const assignment = await tx.lessonAssignment.findUnique({
        where: { sessionId: access.session.id },
        select: { id: true, lessonType: true },
      });
      saved = await tx.assessment.create({
        data: {
          ...data,
          sessionId: access.session.id,
          assignmentId: assignment?.id ?? null,
          studentId: access.session.studentId,
          teacherId: access.session.teacherId,
          lessonType: data.lessonType ?? assignment?.lessonType ?? null,
        },
      });
      await this.events.publish(tx, 'assessment.status_changed', {
        assessmentId: saved.id,
        sessionId: access.session.id,
        status: 'DRAFT',
      });
    }
    if (mistakes) {
      await replaceMistakes(tx, saved.id, mistakes);
    }
    return saved;
  }

  /** A passed range adds memorization, revision or reading progress (AC-23). */
  private async writeProgress(
    assessment: {
      id: string;
      studentId: string;
      teacherId: string;
      result: string | null;
      lessonType: Parameters<typeof progressKindFor>[0] | null;
      completedSurah: number | null;
      completedFromAyah: number | null;
      completedToAyah: number | null;
    },
    tx: Tx,
  ): Promise<void> {
    const { completedSurah, completedFromAyah, completedToAyah, lessonType } = assessment;
    if (
      assessment.result !== 'PASSED' ||
      !lessonType ||
      completedSurah === null ||
      completedFromAyah === null ||
      completedToAyah === null
    ) {
      return;
    }
    await tx.progressRecord.create({
      data: {
        studentId: assessment.studentId,
        assessmentId: assessment.id,
        teacherId: assessment.teacherId,
        kind: progressKindFor(lessonType),
        surahNumber: completedSurah,
        fromAyah: completedFromAyah,
        toAyah: completedToAyah,
      },
    });
  }

  private seesSupervisorNotes(actor: Actor): boolean {
    return this.access.hasStaff(actor, Permission.AssessmentsReview);
  }

  private async reload(actor: Actor, sessionId: string): Promise<AssessmentView> {
    const assessment = await this.repository.findAssessmentForSession(sessionId);
    if (!assessment) {
      throw assessmentNotFound();
    }
    return toAssessmentView(assessment, this.seesSupervisorNotes(actor));
  }

  private record(
    actor: Actor,
    action: string,
    assessmentId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.userId,
        action,
        entityType: 'assessment',
        entityId: assessmentId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}

function validateReferences(body: AssessmentBody): void {
  if (body.completedSurah && body.completedFromAyah && body.completedToAyah) {
    const problem = rangeProblem({
      surah: body.completedSurah,
      fromAyah: body.completedFromAyah,
      toAyah: body.completedToAyah,
    });
    if (problem) {
      throw new InvalidInputError('invalid-ayah-range', problem);
    }
  }
  for (const [index, mistake] of (body.mistakes ?? []).entries()) {
    const problem = rangeProblem({
      surah: mistake.surahNumber,
      fromAyah: mistake.ayahNumber,
      toAyah: mistake.ayahNumber,
    });
    if (problem) {
      throw new InvalidInputError('invalid-ayah-range', problem, { mistake: index });
    }
  }
}

async function replaceMistakes(
  tx: Tx,
  assessmentId: string,
  mistakes: NonNullable<AssessmentBody['mistakes']>,
): Promise<void> {
  await tx.mistakeRecord.deleteMany({ where: { assessmentId } });
  if (mistakes.length > 0) {
    await tx.mistakeRecord.createMany({
      data: mistakes.map((mistake) => ({
        assessmentId,
        surahNumber: mistake.surahNumber,
        ayahNumber: mistake.ayahNumber,
        kind: mistake.kind,
        note: mistake.note ?? null,
      })),
    });
  }
}

function snapshot(assessment: AssessmentWithMistakes): Prisma.InputJsonObject {
  const values: Record<string, Prisma.InputJsonValue | null> = {};
  for (const field of REVISABLE_FIELDS) {
    values[field] = assessment[field];
  }
  values['mistakes'] = assessment.mistakes.map((mistake) => ({
    surahNumber: mistake.surahNumber,
    ayahNumber: mistake.ayahNumber,
    kind: mistake.kind,
    note: mistake.note,
  }));
  return values;
}

/** Drops undefined keys so Prisma leaves those columns alone; null still clears. */
function stripUndefined<T extends Record<string, unknown>>(
  value: T,
): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}

function assessmentNotFound(): NotFoundError {
  return new NotFoundError('assessment-not-found', 'There is no assessment for this class.');
}

function changedMeanwhile(): ConflictError {
  return new ConflictError(
    'assessment-changed',
    'The assessment changed meanwhile. Reload and try again.',
  );
}
