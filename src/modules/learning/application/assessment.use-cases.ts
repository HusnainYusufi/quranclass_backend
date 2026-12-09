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
import { addDays, utcToZoned } from '../../../common/time/zoned.js';
import { SettingsFacade } from '../../settings/index.js';
import {
  canUstadCorrect,
  DRAFTABLE_SESSION_STATUSES,
  missingForSubmission,
  SUBMITTABLE_SESSION_STATUSES,
} from '../domain/assessment-policy.js';
import { progressKindFor, skillFor } from '../domain/progress.js';
import { rangeProblem } from '../domain/quran.js';
import { cycleFor, trackCovers } from '../domain/revision.js';
import {
  type AssessmentWithMistakes,
  LearningRepository,
} from '../infrastructure/learning.repository.js';
import type {
  AdminAssessmentListQuery,
  AdminAssessmentView,
  AssessmentBody,
  AssessmentCorrectionBody,
  AssessmentRevisionView,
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
  'qaidaLesson',
  'qaidaPage',
  'exercise',
  'tajweedTopic',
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
    private readonly settings: SettingsFacade,
  ) {}

  /** Ustad, learner or guardian (submitted only) and reading staff. */
  async get(actor: Actor, sessionId: string): Promise<AssessmentView> {
    const access = await this.access.forSession(actor, sessionId);
    const assessment = await this.repository.findAssessmentForSession(sessionId);
    if (!assessment || (access.role === 'LEARNER' && assessment.status !== 'SUBMITTED')) {
      throw assessmentNotFound();
    }
    return toAssessmentView(
      assessment,
      this.seesSupervisorNotes(actor),
      await this.correctionDays(),
    );
  }

  /** The audited corrections of a submitted assessment, newest first (Ustad and staff). */
  async revisions(actor: Actor, sessionId: string): Promise<{ items: AssessmentRevisionView[] }> {
    const access = await this.access.forSession(actor, sessionId);
    if (access.role === 'LEARNER') {
      throw assessmentNotFound();
    }
    const assessment = await this.repository.findAssessmentForSession(sessionId);
    if (!assessment) {
      throw assessmentNotFound();
    }
    const rows = await this.prisma.assessmentRevision.findMany({
      where: { assessmentId: assessment.id },
      orderBy: { revision: 'desc' },
    });
    const names = await this.names.users(rows.map((row) => row.editedById));
    return {
      items: rows.map((row) => ({
        revision: row.revision,
        reason: row.reason,
        editedById: row.editedById,
        editedByName: names.get(row.editedById) ?? null,
        previous:
          row.previous && typeof row.previous === 'object' && !Array.isArray(row.previous)
            ? (row.previous as Record<string, unknown>)
            : {},
        createdAt: row.createdAt,
      })),
    };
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
        hasQaidaLesson: draft.qaidaLesson !== null,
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
      await this.writeSkill(draft, tx);
      await this.advanceRevision(draft, access.teacher?.timezone ?? 'UTC', now, tx);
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
    const correctionDays = await this.correctionDays();
    if (!reviewer && !canUstadCorrect(assessment.submittedAt, correctionDays, new Date())) {
      throw new InvalidStateError(
        'assessment-correction-window-closed',
        'The time to correct this assessment has passed. Ask an academic supervisor.',
        { days: correctionDays },
      );
    }
    const next = { ...assessment, ...stripUndefined(fields) };
    const missing = missingForSubmission({
      result: next.result,
      lessonType: next.lessonType,
      hasCompletedRange: next.completedSurah !== null,
      hasQaidaLesson: next.qaidaLesson !== null,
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
      await tx.skillRecord.deleteMany({ where: { assessmentId: assessment.id } });
      await this.writeSkill(updated, tx);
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
      await this.correctionDays(),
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
    const [names, days] = await Promise.all([
      this.names.parties(page.items),
      this.correctionDays(),
    ]);
    return {
      items: page.items.map((row) => ({
        ...toAssessmentView(row, true, days),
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
    const [names, days] = await Promise.all([
      this.names.parties([assessment]),
      this.correctionDays(),
    ]);
    return {
      ...toAssessmentView(assessment, true, days),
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
        select: {
          id: true,
          lessonType: true,
          qaidaLesson: true,
          qaidaPage: true,
          tajweedTopic: true,
        },
      });
      saved = await tx.assessment.create({
        data: {
          ...data,
          sessionId: access.session.id,
          assignmentId: assignment?.id ?? null,
          studentId: access.session.studentId,
          teacherId: access.session.teacherId,
          lessonType: data.lessonType ?? assignment?.lessonType ?? null,
          qaidaLesson: data.qaidaLesson ?? assignment?.qaidaLesson ?? null,
          qaidaPage: data.qaidaPage ?? assignment?.qaidaPage ?? null,
          tajweedTopic: data.tajweedTopic ?? assignment?.tajweedTopic ?? null,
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
    const kind = lessonType ? progressKindFor(lessonType) : null;
    if (
      assessment.result !== 'PASSED' ||
      !lessonType ||
      !kind ||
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
        kind,
        lessonType,
        surahNumber: completedSurah,
        fromAyah: completedFromAyah,
        toAyah: completedToAyah,
      },
    });
  }

  /** A Qaida lesson or Tajweed topic practised or mastered (PRD §13, §15). */
  private async writeSkill(
    assessment: {
      id: string;
      studentId: string;
      teacherId: string;
      result: AssessmentView['result'];
      lessonType: AssessmentView['lessonType'];
      qaidaLesson: number | null;
      tajweedTopic: string | null;
    },
    tx: Tx,
  ): Promise<void> {
    const skill = skillFor(assessment);
    if (!skill) {
      return;
    }
    await tx.skillRecord.create({
      data: {
        studentId: assessment.studentId,
        assessmentId: assessment.id,
        teacherId: assessment.teacherId,
        ...skill,
      },
    });
  }

  /**
   * A passed Sabqi, Manzil or Dohrai lesson moves the due date of every
   * matching revision track its range touches (PRD §13, §15).
   */
  private async advanceRevision(
    assessment: {
      studentId: string;
      result: AssessmentView['result'];
      lessonType: AssessmentView['lessonType'];
      completedSurah: number | null;
      completedFromAyah: number | null;
      completedToAyah: number | null;
    },
    timeZone: string,
    now: Date,
    tx: Tx,
  ): Promise<void> {
    const cycle = cycleFor(assessment.lessonType);
    const { completedSurah, completedFromAyah, completedToAyah } = assessment;
    if (
      assessment.result !== 'PASSED' ||
      !cycle ||
      completedSurah === null ||
      completedFromAyah === null ||
      completedToAyah === null
    ) {
      return;
    }
    const range = { surah: completedSurah, fromAyah: completedFromAyah, toAyah: completedToAyah };
    const tracks = await tx.revisionTrack.findMany({
      where: { studentId: assessment.studentId, cycle, active: true },
    });
    const today = utcToZoned(now, timeZone).date;
    for (const track of tracks.filter((candidate) => trackCovers(candidate, range))) {
      await tx.revisionTrack.update({
        where: { id: track.id },
        data: {
          lastRevisedAt: now,
          nextDueOn: new Date(`${addDays(today, track.intervalDays)}T00:00:00Z`),
        },
      });
    }
  }

  private correctionDays(): Promise<number> {
    return this.settings.get('learning.assessmentCorrectionDays');
  }

  private seesSupervisorNotes(actor: Actor): boolean {
    return this.access.hasStaff(actor, Permission.AssessmentsReview);
  }

  private async reload(actor: Actor, sessionId: string): Promise<AssessmentView> {
    const assessment = await this.repository.findAssessmentForSession(sessionId);
    if (!assessment) {
      throw assessmentNotFound();
    }
    return toAssessmentView(
      assessment,
      this.seesSupervisorNotes(actor),
      await this.correctionDays(),
    );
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
