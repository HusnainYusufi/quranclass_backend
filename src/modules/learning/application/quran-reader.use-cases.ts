import { Injectable } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { MushafEdition, QuranBookmark } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { rangeProblem, surah } from '../domain/quran.js';
import type {
  BookmarkView,
  CreateBookmarkBody,
  MushafEditionView,
  MushafPageView,
} from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';

const MAX_BOOKMARKS = 200;

/**
 * The Quran reader (PRD §13, §16): licensed, verified editions only. Text is
 * imported from the licensed dataset (scripts/quran/import-mushaf.ts) and
 * shown to learners once an academic supervisor verifies the edition.
 * Bookmarks store references, never text.
 */
@Injectable()
export class QuranReaderUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LearningAccess,
    private readonly audit: AuditFacade,
  ) {}

  /** Public: verified editions. Staff with curriculum.manage also see unverified ones. */
  async editions(actor: Actor | null): Promise<{ items: MushafEditionView[] }> {
    const staff =
      actor !== null &&
      this.access.hasStaff(actor, Permission.CurriculumManage, Permission.AssessmentsReview);
    const rows = await this.prisma.mushafEdition.findMany({
      where: staff ? {} : { status: 'VERIFIED' },
      include: { _count: { select: { ayahs: true } } },
      orderBy: { name: 'asc' },
    });
    return { items: rows.map(toEditionView) };
  }

  /** One page of a verified edition. */
  async page(editionKey: string, page: number): Promise<MushafPageView> {
    const edition = await this.prisma.mushafEdition.findUnique({ where: { key: editionKey } });
    if (!edition || edition.status !== 'VERIFIED') {
      throw new NotFoundError(
        'mushaf-text-unavailable',
        'This Quran edition is not available. Text is shown only from a licensed, verified edition.',
      );
    }
    if (page < 1 || page > edition.pageCount) {
      throw new InvalidInputError(
        'mushaf-page-invalid',
        `Pages run from 1 to ${edition.pageCount}.`,
      );
    }
    const ayahs = await this.prisma.ayahText.findMany({
      where: { editionId: edition.id, page },
      orderBy: [{ surah: 'asc' }, { ayah: 'asc' }],
    });
    return {
      edition: edition.key,
      page,
      pageCount: edition.pageCount,
      ayahs: ayahs.map((row) => ({
        surah: row.surah,
        ayah: row.ayah,
        text: row.text,
        juz: row.juz,
        hizb: row.hizb,
      })),
    };
  }

  /** Academic sign-off before learners see an imported edition. */
  async verify(actor: Actor, editionId: string, notes: string | null): Promise<MushafEditionView> {
    const edition = await this.prisma.mushafEdition.findUnique({
      where: { id: editionId },
      include: { _count: { select: { ayahs: true } } },
    });
    if (!edition) {
      throw editionNotFound();
    }
    if (edition.status !== 'IMPORTED') {
      throw new InvalidStateError(
        'mushaf-not-importable',
        'Only an imported edition can be verified.',
        {
          status: edition.status,
        },
      );
    }
    if (edition._count.ayahs === 0) {
      throw new InvalidStateError('mushaf-empty', 'This edition has no imported text.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.mushafEdition.update({
        where: { id: editionId },
        data: { status: 'VERIFIED', verifiedById: actor.userId, verifiedAt: new Date(), notes },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'mushaf_edition.verified',
          entityType: 'mushaf_edition',
          entityId: editionId,
          metadata: { key: edition.key },
        },
        tx,
      );
    });
    return this.editionView(editionId);
  }

  async withdraw(
    actor: Actor,
    editionId: string,
    notes: string | null,
  ): Promise<MushafEditionView> {
    const edition = await this.prisma.mushafEdition.findUnique({ where: { id: editionId } });
    if (!edition) {
      throw editionNotFound();
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.mushafEdition.update({
        where: { id: editionId },
        data: { status: 'WITHDRAWN', notes },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'mushaf_edition.withdrawn',
          entityType: 'mushaf_edition',
          entityId: editionId,
          metadata: { key: edition.key },
        },
        tx,
      );
    });
    return this.editionView(editionId);
  }

  async listBookmarks(actor: Actor, studentId: string): Promise<{ items: BookmarkView[] }> {
    await this.access.forStudent(actor, studentId);
    const rows = await this.prisma.quranBookmark.findMany({
      where: { studentId },
      orderBy: [{ surahNumber: 'asc' }, { ayahNumber: 'asc' }],
      take: MAX_BOOKMARKS,
    });
    return { items: rows.map(toBookmarkView) };
  }

  /** The learner, or their guardian, bookmarks a surah and ayah. */
  async addBookmark(
    actor: Actor,
    studentId: string,
    body: CreateBookmarkBody,
  ): Promise<BookmarkView> {
    if ((await this.access.forStudent(actor, studentId)) !== 'LEARNER') {
      throw new NotFoundError('student-not-found', 'The learner does not exist.');
    }
    const problem = rangeProblem({
      surah: body.surahNumber,
      fromAyah: body.ayahNumber,
      toAyah: body.ayahNumber,
    });
    if (problem) {
      throw new InvalidInputError('invalid-ayah-range', problem);
    }
    if ((await this.prisma.quranBookmark.count({ where: { studentId } })) >= MAX_BOOKMARKS) {
      throw new InvalidStateError(
        'bookmark-limit',
        `A learner can keep up to ${MAX_BOOKMARKS} bookmarks.`,
      );
    }
    try {
      const created = await this.prisma.quranBookmark.create({
        data: {
          studentId,
          surahNumber: body.surahNumber,
          ayahNumber: body.ayahNumber,
          label: body.label ?? null,
          createdById: actor.userId,
        },
      });
      return toBookmarkView(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('bookmark-exists', 'This ayah is already bookmarked.');
      }
      throw error;
    }
  }

  async removeBookmark(actor: Actor, bookmarkId: string): Promise<void> {
    const bookmark = await this.prisma.quranBookmark.findUnique({ where: { id: bookmarkId } });
    const role = bookmark
      ? await this.access.forStudent(actor, bookmark.studentId).catch(() => null)
      : null;
    if (!bookmark || role !== 'LEARNER') {
      throw new NotFoundError('bookmark-not-found', 'The bookmark does not exist.');
    }
    await this.prisma.quranBookmark.delete({ where: { id: bookmarkId } });
  }

  private async editionView(id: string): Promise<MushafEditionView> {
    const row = await this.prisma.mushafEdition.findUniqueOrThrow({
      where: { id },
      include: { _count: { select: { ayahs: true } } },
    });
    return toEditionView(row);
  }
}

function toEditionView(row: MushafEdition & { _count: { ayahs: number } }): MushafEditionView {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    nameUr: row.nameUr,
    script: row.script,
    linesPerPage: row.linesPerPage,
    pageCount: row.pageCount,
    sourceName: row.sourceName,
    licence: row.licence,
    status: row.status,
    verifiedAt: row.verifiedAt,
    ayahCount: row._count.ayahs,
  };
}

function toBookmarkView(row: QuranBookmark): BookmarkView {
  return {
    id: row.id,
    studentId: row.studentId,
    surahNumber: row.surahNumber,
    surahName: surah(row.surahNumber)?.transliteration ?? String(row.surahNumber),
    ayahNumber: row.ayahNumber,
    label: row.label,
    createdAt: row.createdAt,
  };
}

function editionNotFound(): NotFoundError {
  return new NotFoundError('mushaf-edition-not-found', 'The edition does not exist.');
}
