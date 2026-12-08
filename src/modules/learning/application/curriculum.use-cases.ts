import { Injectable } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import {
  assertEditable,
  type CurriculumAction,
  planCurriculumTransition,
} from '../domain/curriculum-status.js';
import { rangeProblem } from '../domain/quran.js';
import {
  type CurriculumWithLessons,
  LearningRepository,
} from '../infrastructure/learning.repository.js';
import type {
  AdminCurriculumListQuery,
  CreateCurriculumBody,
  CurriculumListQuery,
  CurriculumSummary,
  CurriculumView,
  LessonBody,
  UpdateCurriculumBody,
  UpdateLessonBody,
} from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';
import { LearningNames } from './learning-names.js';
import { toCurriculumSummary, toCurriculumView } from './views.js';

/** Curricula and lessons, published only after academic review (PRD §13). */
@Injectable()
export class CurriculumUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LearningRepository,
    private readonly access: LearningAccess,
    private readonly audit: AuditFacade,
    private readonly names: LearningNames,
  ) {}

  async listPublished(query: CurriculumListQuery): Promise<Page<CurriculumSummary>> {
    const page = await this.list({ ...filters(query), status: 'PUBLISHED' }, query);
    return {
      items: page.items.map(({ authorIds: _authorIds, ...row }) => row),
      nextCursor: page.nextCursor,
    };
  }

  async listAll(query: AdminCurriculumListQuery): Promise<Page<CurriculumSummary>> {
    const page = await this.list(
      { ...filters(query), ...(query.status ? { status: query.status } : {}) },
      query,
    );
    return { items: await this.withAuthors(page.items), nextCursor: page.nextCursor };
  }

  /** Published curricula for everyone; any status for curriculum staff. */
  async getVisible(actor: Actor, id: string): Promise<CurriculumView> {
    const curriculum = await this.repository.findCurriculum(id);
    const staff = this.access.hasStaff(
      actor,
      Permission.CurriculumManage,
      Permission.AssessmentsReview,
    );
    if (!curriculum || (curriculum.status !== 'PUBLISHED' && !staff)) {
      throw curriculumNotFound();
    }
    const view = toCurriculumView(curriculum);
    return staff ? this.withAuthor(view, curriculum) : view;
  }

  async create(actor: Actor, body: CreateCurriculumBody): Promise<CurriculumView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const curriculum = await tx.curriculum.create({
        data: {
          specialization: body.specialization,
          level: body.level,
          title: body.title,
          titleUr: body.titleUr ?? null,
          description: body.description ?? null,
          createdById: actor.userId,
        },
      });
      await this.record(actor, 'curriculum.created', curriculum.id, tx);
      return curriculum.id;
    });
    return this.reload(id);
  }

  async update(actor: Actor, id: string, body: UpdateCurriculumBody): Promise<CurriculumView> {
    await this.load(id);
    await this.prisma.$transaction(async (tx) => {
      await this.mustLockDraft(id, tx);
      await tx.curriculum.update({ where: { id }, data: body });
      await this.record(actor, 'curriculum.updated', id, tx, { fields: Object.keys(body) });
    });
    return this.reload(id);
  }

  /**
   * Workflow step. Approval and requesting changes need curriculum.manage or
   * assessments.review, by someone other than the author (PRD §13).
   */
  async transition(
    actor: Actor,
    id: string,
    action: CurriculumAction,
    note?: string | null,
  ): Promise<CurriculumView> {
    const curriculum = await this.load(id);
    const to = planCurriculumTransition(curriculum.status, action);
    if (action === 'approve' || action === 'requestChanges') {
      this.access.requireStaff(actor, Permission.CurriculumManage, Permission.AssessmentsReview);
      if (curriculum.createdById === actor.userId) {
        throw new InvalidStateError(
          'curriculum-self-review',
          'Someone other than the author must review this curriculum.',
        );
      }
    }
    if (action === 'submit' && curriculum.lessons.length === 0) {
      throw new InvalidStateError('curriculum-empty', 'Add at least one lesson before review.');
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.curriculum.updateMany({
        where: { id, status: curriculum.status },
        data: {
          status: to,
          ...(action === 'approve' ? { reviewedById: actor.userId, publishedAt: now } : {}),
          ...(action === 'requestChanges' ? { reviewedById: actor.userId } : {}),
        },
      });
      if (count !== 1) {
        throw changedMeanwhile();
      }
      await this.record(actor, `curriculum.${actionVerb(action)}`, id, tx, {
        from: curriculum.status,
        to,
        ...(note ? { note } : {}),
      });
    });
    return this.reload(id);
  }

  async addLesson(actor: Actor, curriculumId: string, body: LessonBody): Promise<CurriculumView> {
    await this.load(curriculumId);
    checkLessonRange(body);
    await this.prisma.$transaction(async (tx) => {
      await this.mustLockDraft(curriculumId, tx);
      const last = await tx.lesson.aggregate({
        where: { curriculumId },
        _max: { sequence: true },
      });
      const lesson = await tx.lesson.create({
        data: {
          curriculumId,
          sequence: (last._max.sequence ?? 0) + 1,
          title: body.title,
          titleUr: body.titleUr ?? null,
          objectives: body.objectives ?? null,
          content: body.content ?? null,
          lessonType: body.lessonType,
          surahNumber: body.surahNumber ?? null,
          fromAyah: body.fromAyah ?? null,
          toAyah: body.toAyah ?? null,
          qaidaLesson: body.qaidaLesson ?? null,
          qaidaPage: body.qaidaPage ?? null,
          exercise: body.exercise ?? null,
          completionCriteria: body.completionCriteria ?? null,
          tajweedTopic: body.tajweedTopic ?? null,
        },
      });
      await this.record(actor, 'curriculum.lesson_added', curriculumId, tx, {
        lessonId: lesson.id,
      });
    });
    return this.reload(curriculumId);
  }

  async updateLesson(
    actor: Actor,
    curriculumId: string,
    lessonId: string,
    body: UpdateLessonBody,
  ): Promise<CurriculumView> {
    const curriculum = await this.load(curriculumId);
    const lesson = curriculum.lessons.find((candidate) => candidate.id === lessonId);
    if (!lesson) {
      throw lessonNotFound();
    }
    checkLessonRange({
      surahNumber: body.surahNumber === undefined ? lesson.surahNumber : body.surahNumber,
      fromAyah: body.fromAyah === undefined ? lesson.fromAyah : body.fromAyah,
      toAyah: body.toAyah === undefined ? lesson.toAyah : body.toAyah,
    });
    await this.prisma.$transaction(async (tx) => {
      await this.mustLockDraft(curriculumId, tx);
      await tx.lesson.update({ where: { id: lessonId }, data: body });
      await this.record(actor, 'curriculum.lesson_updated', curriculumId, tx, { lessonId });
    });
    return this.reload(curriculumId);
  }

  async removeLesson(
    actor: Actor,
    curriculumId: string,
    lessonId: string,
  ): Promise<CurriculumView> {
    const curriculum = await this.load(curriculumId);
    if (!curriculum.lessons.some((lesson) => lesson.id === lessonId)) {
      throw lessonNotFound();
    }
    const remaining = curriculum.lessons
      .filter((lesson) => lesson.id !== lessonId)
      .map((lesson) => lesson.id);
    await this.prisma.$transaction(async (tx) => {
      await this.mustLockDraft(curriculumId, tx);
      await tx.lesson.delete({ where: { id: lessonId } });
      await resequence(tx, remaining);
      await this.record(actor, 'curriculum.lesson_removed', curriculumId, tx, { lessonId });
    });
    return this.reload(curriculumId);
  }

  async reorderLessons(
    actor: Actor,
    curriculumId: string,
    lessonIds: readonly string[],
  ): Promise<CurriculumView> {
    const curriculum = await this.load(curriculumId);
    const current = new Set(curriculum.lessons.map((lesson) => lesson.id));
    if (lessonIds.length !== current.size || !lessonIds.every((id) => current.has(id))) {
      throw new InvalidInputError(
        'lesson-order-mismatch',
        'Send every lesson of the curriculum exactly once.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await this.mustLockDraft(curriculumId, tx);
      await resequence(tx, lessonIds);
      await this.record(actor, 'curriculum.lessons_reordered', curriculumId, tx);
    });
    return this.reload(curriculumId);
  }

  private async list(
    where: Prisma.CurriculumWhereInput,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<Page<CurriculumSummary & { authorIds: AuthorIds }>> {
    const rows = await this.repository.listCurricula(where, query.cursor, query.limit);
    const page = toPage(rows, query.limit);
    return {
      items: page.items.map((row) => ({
        ...toCurriculumSummary(row, row._count.lessons),
        authorIds: { createdById: row.createdById, reviewedById: row.reviewedById },
      })),
      nextCursor: page.nextCursor,
    };
  }

  /** Adds author and reviewer for staff, so the portal hides Approve from the author. */
  private async withAuthors(
    rows: readonly (CurriculumSummary & { authorIds: AuthorIds })[],
  ): Promise<CurriculumSummary[]> {
    const names = await this.names.users(
      rows.flatMap((row) => [row.authorIds.createdById, row.authorIds.reviewedById]),
    );
    return rows.map(({ authorIds, ...row }) => ({
      ...row,
      ...authorFields(authorIds, names),
    }));
  }

  private async withAuthor(view: CurriculumView, ids: AuthorIds): Promise<CurriculumView> {
    const names = await this.names.users([ids.createdById, ids.reviewedById]);
    return { ...view, ...authorFields(ids, names) };
  }

  private async load(id: string): Promise<CurriculumWithLessons> {
    const curriculum = await this.repository.findCurriculum(id);
    if (!curriculum) {
      throw curriculumNotFound();
    }
    return curriculum;
  }

  /** After a staff change: the staff view, with author and reviewer. */
  private async reload(id: string): Promise<CurriculumView> {
    const curriculum = await this.load(id);
    return this.withAuthor(toCurriculumView(curriculum), curriculum);
  }

  private async mustLockDraft(id: string, tx: Tx): Promise<void> {
    if (!(await this.repository.lockDraft(id, tx))) {
      const current = await tx.curriculum.findUnique({ where: { id }, select: { status: true } });
      assertEditable(current?.status ?? 'ARCHIVED');
      throw changedMeanwhile();
    }
  }

  private record(
    actor: Actor,
    action: string,
    curriculumId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.userId,
        action,
        entityType: 'curriculum',
        entityId: curriculumId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}

interface AuthorIds {
  readonly createdById: string;
  readonly reviewedById: string | null;
}

function authorFields(ids: AuthorIds, names: ReadonlyMap<string, string>) {
  return {
    createdById: ids.createdById,
    createdByName: names.get(ids.createdById) ?? null,
    reviewedById: ids.reviewedById,
    reviewedByName: ids.reviewedById ? (names.get(ids.reviewedById) ?? null) : null,
  };
}

function filters(query: CurriculumListQuery): Prisma.CurriculumWhereInput {
  return {
    ...(query.specialization ? { specialization: query.specialization } : {}),
    ...(query.level ? { level: query.level } : {}),
  };
}

/** Rewrites sequences to 1..n in the given order, in two phases to respect the unique index. */
async function resequence(tx: Tx, lessonIds: readonly string[]): Promise<void> {
  for (const [index, id] of lessonIds.entries()) {
    await tx.lesson.update({ where: { id }, data: { sequence: -(index + 1) } });
  }
  for (const [index, id] of lessonIds.entries()) {
    await tx.lesson.update({ where: { id }, data: { sequence: index + 1 } });
  }
}

function checkLessonRange(range: {
  surahNumber?: number | null;
  fromAyah?: number | null;
  toAyah?: number | null;
}): void {
  const { surahNumber, fromAyah, toAyah } = range;
  if ((surahNumber ?? null) === null && (fromAyah ?? null) === null && (toAyah ?? null) === null) {
    return;
  }
  if (!surahNumber || !fromAyah || !toAyah) {
    throw new InvalidInputError(
      'invalid-ayah-range',
      'Give surahNumber, fromAyah and toAyah together, or none of them.',
    );
  }
  const problem = rangeProblem({ surah: surahNumber, fromAyah, toAyah });
  if (problem) {
    throw new InvalidInputError('invalid-ayah-range', problem);
  }
}

function actionVerb(action: CurriculumAction): string {
  const verbs: Record<CurriculumAction, string> = {
    submit: 'submitted',
    approve: 'published',
    requestChanges: 'changes_requested',
    archive: 'archived',
    restore: 'restored',
  };
  return verbs[action];
}

function curriculumNotFound(): NotFoundError {
  return new NotFoundError('curriculum-not-found', 'The curriculum does not exist.');
}

function lessonNotFound(): NotFoundError {
  return new NotFoundError('lesson-not-found', 'The lesson does not exist.');
}

function changedMeanwhile(): ConflictError {
  return new ConflictError(
    'curriculum-changed',
    'The curriculum changed meanwhile. Reload and try again.',
  );
}
