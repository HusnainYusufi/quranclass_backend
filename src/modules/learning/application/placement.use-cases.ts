import { Injectable } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidInputError } from '../../../common/errors/domain-error.js';
import type { PlacementAssessment } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { StudentsFacade } from '../../students/index.js';
import { rangeProblem } from '../domain/quran.js';
import type { CreatePlacementBody, PlacementView } from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';
import { LearningNames } from './learning-names.js';

/**
 * Initial placement (PRD §13): the Ustad (usually after the trial class) or
 * an academic supervisor records the entry stage and level, which becomes
 * the learner's current objective and level.
 */
@Injectable()
export class PlacementUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LearningAccess,
    private readonly classes: ClassesFacade,
    private readonly students: StudentsFacade,
    private readonly names: LearningNames,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
  ) {}

  async create(actor: Actor, studentId: string, body: CreatePlacementBody): Promise<PlacementView> {
    let teacherId: string | null = null;
    if (this.access.hasStaff(actor, Permission.AssessmentsReview)) {
      await this.access.forStudent(actor, studentId);
    } else {
      teacherId = (await this.access.teacherOfStudent(actor, studentId)).id;
    }
    if (body.sessionId) {
      const session = await this.classes.getSession(body.sessionId);
      if (!session || session.studentId !== studentId) {
        throw new InvalidInputError(
          'placement-session-invalid',
          'The class is not one of this learner.',
        );
      }
    }
    if (body.surahNumber && body.fromAyah) {
      const problem = rangeProblem({
        surah: body.surahNumber,
        fromAyah: body.fromAyah,
        toAyah: body.fromAyah,
      });
      if (problem) {
        throw new InvalidInputError('invalid-ayah-range', problem);
      }
    }
    if (body.recommendedCurriculumId) {
      const curriculum = await this.prisma.curriculum.findUnique({
        where: { id: body.recommendedCurriculumId },
        select: { status: true },
      });
      if (curriculum?.status !== 'PUBLISHED') {
        throw new InvalidInputError(
          'curriculum-not-available',
          'The program must be a published curriculum.',
        );
      }
    }
    const placement = await this.prisma.$transaction(async (tx) => {
      const created = await tx.placementAssessment.create({
        data: {
          studentId,
          sessionId: body.sessionId ?? null,
          assessedById: actor.userId,
          teacherId,
          specialization: body.specialization,
          level: body.level,
          startingPoint: body.startingPoint ?? null,
          qaidaLesson: body.qaidaLesson ?? null,
          surahNumber: body.surahNumber ?? null,
          fromAyah: body.fromAyah ?? null,
          recommendedCurriculumId: body.recommendedCurriculumId ?? null,
          notes: body.notes ?? null,
        },
      });
      await this.students.applyPlacement(tx, studentId, {
        learningObjective: body.specialization,
        currentLevel: body.level,
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'placement.recorded',
          entityType: 'placement_assessment',
          entityId: created.id,
          metadata: { studentId, specialization: body.specialization, level: body.level },
        },
        tx,
      );
      await this.events.publish(tx, 'placement.recorded', {
        placementId: created.id,
        studentId,
        specialization: body.specialization,
        level: body.level,
      });
      return created;
    });
    return (await this.views([placement]))[0] as PlacementView;
  }

  async list(actor: Actor, studentId: string): Promise<{ items: PlacementView[] }> {
    await this.access.forStudent(actor, studentId);
    const rows = await this.prisma.placementAssessment.findMany({
      where: { studentId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { items: await this.views(rows) };
  }

  private async views(rows: readonly PlacementAssessment[]): Promise<PlacementView[]> {
    const curriculumIds = rows
      .map((row) => row.recommendedCurriculumId)
      .filter((id): id is string => id !== null);
    const [users, curricula] = await Promise.all([
      this.names.users(rows.map((row) => row.assessedById)),
      curriculumIds.length
        ? this.prisma.curriculum.findMany({
            where: { id: { in: curriculumIds } },
            select: { id: true, title: true },
          })
        : Promise.resolve([]),
    ]);
    const titles = new Map(curricula.map((curriculum) => [curriculum.id, curriculum.title]));
    return rows.map((row) => ({
      id: row.id,
      studentId: row.studentId,
      sessionId: row.sessionId,
      assessedById: row.assessedById,
      assessedByName: users.get(row.assessedById) ?? null,
      teacherId: row.teacherId,
      specialization: row.specialization,
      level: row.level,
      startingPoint: row.startingPoint,
      qaidaLesson: row.qaidaLesson,
      surahNumber: row.surahNumber,
      fromAyah: row.fromAyah,
      recommendedCurriculumId: row.recommendedCurriculumId,
      recommendedCurriculumTitle: row.recommendedCurriculumId
        ? (titles.get(row.recommendedCurriculumId) ?? null)
        : null,
      notes: row.notes,
      createdAt: row.createdAt,
    }));
  }
}
