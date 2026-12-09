import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError } from '../../../common/errors/domain-error.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import type { AdminTeacherView } from '../teachers.contracts.js';
import type { AdminTeacherDetailView, RerankTeacherBody } from '../lifecycle.contracts.js';
import { ApprovalUseCases } from './approval.use-cases.js';
import { teacherNotFound } from './catalog.queries.js';
import { toAdminTeacher } from './views.js';

/** Ranks below this need no history (applicants have none). */
const RANKED_STATUSES = ['PENDING_AGREEMENT', 'ACTIVE', 'SUSPENDED'] as const;

/**
 * Staff view and decisions on one approved Ustad (PRD §6, §17, §20): the full
 * profile with rank history, rank re-evaluation and the emergency
 * safeguarding suspension.
 */
@Injectable()
export class LifecycleUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approval: ApprovalUseCases,
    private readonly identity: IdentityFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  async detail(teacherId: string): Promise<AdminTeacherDetailView> {
    const teacher = await this.prisma.teacherProfile.findUnique({
      where: { id: teacherId },
      include: { rankHistory: { orderBy: { createdAt: 'desc' }, take: 50 } },
    });
    if (!teacher || teacher.status === 'APPLICANT') {
      throw teacherNotFound();
    }
    const [pendingRateProposals, pendingChangeRequests, names] = await Promise.all([
      this.prisma.rateProposal.count({ where: { teacherId, status: 'PENDING' } }),
      this.prisma.teacherChangeRequest.count({ where: { teacherId, status: 'PENDING' } }),
      this.identity.findContacts(teacher.rankHistory.map((record) => record.assignedById)),
    ]);
    return {
      ...toAdminTeacher(teacher),
      headline: teacher.headline,
      bio: teacher.bio,
      yearsExperience: teacher.yearsExperience,
      languages: teacher.languages,
      specializations: teacher.specializations,
      ageGroups: teacher.ageGroups,
      credentials: teacher.credentials,
      timezone: teacher.timezone,
      agreementAcceptedAt: teacher.agreementAcceptedAt?.toISOString() ?? null,
      ratingAverage:
        teacher.ratingCount > 0
          ? Math.round((teacher.ratingSum / teacher.ratingCount) * 100) / 100
          : null,
      ratingCount: teacher.ratingCount,
      completedClasses: teacher.completedClasses,
      activeStudents: teacher.activeStudents,
      rankHistory: teacher.rankHistory.map((record) => ({
        id: record.id,
        rank: record.rank,
        scoreHundredths: record.scoreHundredths,
        source: record.source,
        reason: record.reason,
        assignedById: record.assignedById,
        assignedByName: names.get(record.assignedById)?.fullName ?? null,
        createdAt: record.createdAt.toISOString(),
      })),
      pendingRateProposals,
      pendingChangeRequests,
    };
  }

  /**
   * `POST /admin/teachers/:id/rank` (PRD §6 "rank reflects ongoing quality
   * evaluation"). Existing bookings keep their price; rank changes the
   * marketplace badge and the rate guidance for future rate decisions.
   */
  async rerank(
    actor: Actor,
    teacherId: string,
    body: RerankTeacherBody,
  ): Promise<AdminTeacherView> {
    const teacher = await this.prisma.teacherProfile.findUnique({ where: { id: teacherId } });
    if (!teacher) {
      throw teacherNotFound();
    }
    if (!(RANKED_STATUSES as readonly string[]).includes(teacher.status)) {
      throw new InvalidStateError(
        'teacher-not-ranked',
        'Only an approved Ustad can be re-ranked.',
        { status: teacher.status },
      );
    }
    if (teacher.rank === body.rank && body.source === 'ADMIN_OVERRIDE') {
      throw new InvalidStateError('rank-unchanged', 'The Ustad already has this rank.');
    }
    const scoreHundredths = body.score === undefined ? null : Math.round(body.score * 100);
    await this.prisma.$transaction(async (tx) => {
      await tx.teacherProfile.update({ where: { id: teacherId }, data: { rank: body.rank } });
      await tx.teacherRankRecord.create({
        data: {
          teacherId,
          rank: body.rank,
          scoreHundredths,
          source: body.source,
          reason: body.reason,
          assignedById: actor.userId,
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'teacher.rank_changed',
          entityType: 'teacher',
          entityId: teacherId,
          metadata: {
            from: teacher.rank,
            to: body.rank,
            source: body.source,
            reason: body.reason,
            scoreHundredths,
          },
        },
        tx,
      );
      await this.events.publish(tx, 'teacher.rank_changed', {
        teacherId,
        userId: teacher.userId,
        rank: body.rank,
        source: body.source,
      });
    });
    const updated = await this.prisma.teacherProfile.findUniqueOrThrow({
      where: { id: teacherId },
    });
    return toAdminTeacher(updated);
  }

  /** Emergency suspension pending a child-safety investigation (PRD §20, §28). */
  safeguardingSuspend(actor: Actor, teacherId: string, reason: string): Promise<AdminTeacherView> {
    return this.approval.changeStatus(actor, teacherId, 'suspend', reason, { safeguarding: true });
  }
}
