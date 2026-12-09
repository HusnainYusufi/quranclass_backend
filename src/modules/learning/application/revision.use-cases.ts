import { Injectable } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { ConflictError, NotFoundError } from '../../../common/errors/domain-error.js';
import { utcToZoned } from '../../../common/time/zoned.js';
import type { RevisionTrack } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { StudentsFacade } from '../../students/index.js';
import { surah } from '../domain/quran.js';
import { DEFAULT_INTERVAL_DAYS, daysOverdue, dueState, lastRevised } from '../domain/revision.js';
import type {
  CreateRevisionTrackBody,
  RevisionTrackView,
  RevisionView,
  UpdateRevisionTrackBody,
} from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';

const DEFAULT_TZ = 'Asia/Karachi';

/** Revision schedule: Sabqi, Manzil and Dohrai tracks with due dates (PRD §13, §15). */
@Injectable()
export class RevisionUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LearningAccess,
    private readonly students: StudentsFacade,
    private readonly audit: AuditFacade,
  ) {}

  /** Learner, guardian, the learner's Ustad and reading staff. */
  async get(
    actor: Actor,
    studentId: string,
    timeZone = DEFAULT_TZ,
    now = new Date(),
  ): Promise<RevisionView> {
    await this.access.forStudent(actor, studentId);
    const today = utcToZoned(now, timeZone).date;
    const [tracks, revised] = await Promise.all([
      this.prisma.revisionTrack.findMany({
        where: { studentId },
        orderBy: [{ active: 'desc' }, { nextDueOn: 'asc' }],
      }),
      this.prisma.progressRecord.findMany({
        where: { studentId, kind: 'REVISION' },
        select: { surahNumber: true, fromAyah: true, toAyah: true, recordedAt: true },
      }),
    ]);
    const last = lastRevised(
      revised.map((row) => ({
        surah: row.surahNumber,
        fromAyah: row.fromAyah,
        toAyah: row.toAyah,
        recordedAt: row.recordedAt,
      })),
    );
    return {
      studentId,
      today,
      tracks: tracks.map((track) => toTrackView(track, today)),
      lastRevisedSurahs: [...last.surahs]
        .sort((a, b) => a[0] - b[0])
        .map(([number, at]) => ({
          surah: number,
          label: surah(number)?.transliteration ?? String(number),
          at,
        })),
      lastRevisedJuz: [...last.juz].sort((a, b) => a[0] - b[0]).map(([juz, at]) => ({ juz, at })),
    };
  }

  /** The learner's Ustad or an academic supervisor adds a track. */
  async create(
    actor: Actor,
    studentId: string,
    body: CreateRevisionTrackBody,
    timeZone = DEFAULT_TZ,
  ): Promise<RevisionTrackView> {
    const teacherId = await this.manager(actor, studentId);
    const today = utcToZoned(new Date(), timeZone).date;
    try {
      const track = await this.prisma.$transaction(async (tx) => {
        const created = await tx.revisionTrack.create({
          data: {
            studentId,
            teacherId,
            scope: body.scope,
            reference: body.reference,
            cycle: body.cycle,
            intervalDays: body.intervalDays ?? DEFAULT_INTERVAL_DAYS[body.cycle],
            nextDueOn: new Date(`${body.nextDueOn ?? today}T00:00:00Z`),
            createdById: actor.userId,
          },
        });
        await this.audit.record(
          {
            actorId: actor.userId,
            action: 'revision_track.created',
            entityType: 'revision_track',
            entityId: created.id,
            metadata: {
              studentId,
              scope: body.scope,
              reference: body.reference,
              cycle: body.cycle,
            },
          },
          tx,
        );
        return created;
      });
      return toTrackView(track, today);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          'revision-track-exists',
          'This learner already revises that Juz or Surah on that cycle.',
        );
      }
      throw error;
    }
  }

  async update(
    actor: Actor,
    trackId: string,
    body: UpdateRevisionTrackBody,
    timeZone = DEFAULT_TZ,
  ): Promise<RevisionTrackView> {
    const existing = await this.prisma.revisionTrack.findUnique({ where: { id: trackId } });
    if (!existing) {
      throw trackNotFound();
    }
    await this.manager(actor, existing.studentId).catch(() => {
      throw trackNotFound();
    });
    const track = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.revisionTrack.update({
        where: { id: trackId },
        data: {
          ...(body.intervalDays !== undefined ? { intervalDays: body.intervalDays } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.nextDueOn ? { nextDueOn: new Date(`${body.nextDueOn}T00:00:00Z`) } : {}),
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'revision_track.updated',
          entityType: 'revision_track',
          entityId: trackId,
          metadata: { ...body },
        },
        tx,
      );
      return updated;
    });
    return toTrackView(track, utcToZoned(new Date(), timeZone).date);
  }

  /** `GET /me/revision-due`: overdue and due-today tracks across the Ustad's learners. */
  async dueForUstad(
    actor: Actor,
    timeZone = DEFAULT_TZ,
  ): Promise<{
    today: string;
    items: (RevisionTrackView & { studentName: string })[];
  }> {
    const teacher = await this.access.activeTeacher(actor);
    const today = utcToZoned(new Date(), timeZone).date;
    const tracks = await this.prisma.revisionTrack.findMany({
      where: {
        active: true,
        nextDueOn: { lte: new Date(`${today}T00:00:00Z`) },
        student: { sessions: { some: { teacherId: teacher.id, status: { not: 'CANCELLED' } } } },
      },
      orderBy: { nextDueOn: 'asc' },
      take: 200,
    });
    const names = await this.students.findSummaries(tracks.map((track) => track.studentId));
    return {
      today,
      items: tracks.map((track) => ({
        ...toTrackView(track, today),
        studentName: names.get(track.studentId)?.fullName ?? '',
      })),
    };
  }

  /** The Ustad (their teacher id) or an academic supervisor (null) who may edit tracks. */
  private async manager(actor: Actor, studentId: string): Promise<string | null> {
    if (this.access.hasStaff(actor, Permission.AssessmentsReview)) {
      await this.access.forStudent(actor, studentId);
      return null;
    }
    return (await this.access.teacherOfStudent(actor, studentId)).id;
  }
}

function toTrackView(track: RevisionTrack, today: string): RevisionTrackView {
  const due = track.nextDueOn.toISOString().slice(0, 10);
  return {
    id: track.id,
    studentId: track.studentId,
    scope: track.scope,
    reference: track.reference,
    label:
      track.scope === 'SURAH'
        ? (surah(track.reference)?.transliteration ?? String(track.reference))
        : `Juz ${track.reference}`,
    cycle: track.cycle,
    intervalDays: track.intervalDays,
    lastRevisedAt: track.lastRevisedAt,
    nextDueOn: due,
    dueState: dueState(due, today),
    daysOverdue: daysOverdue(due, today),
    active: track.active,
  };
}

function trackNotFound(): NotFoundError {
  return new NotFoundError('revision-track-not-found', 'The revision track does not exist.');
}
