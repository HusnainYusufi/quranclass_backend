import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Role } from '../../../common/auth/role.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import {
  DocumentType,
  InterviewStatus,
  type Prisma,
  type TeacherProfile,
  type TeacherStatus,
} from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { approvalBlockers } from '../domain/application-policies.js';
import { planApplicationTransition } from '../domain/application-status.js';
import { planTeacherTransition, type TeacherAction } from '../domain/teacher-status.js';
import { ApplicationRepository } from '../infrastructure/application.repository.js';
import { TeacherRepository } from '../infrastructure/teacher.repository.js';
import {
  type AdminTeacherView,
  type ApproveTeacherBody,
  CREDENTIAL_TYPES,
  type OwnTeacherProfile,
  type UpdateOwnProfileBody,
} from '../teachers.contracts.js';
import { teacherNotFound } from './catalog.queries.js';
import { toAdminTeacher, toOwnProfile } from './views.js';

const CREDENTIALS: ReadonlySet<string> = new Set(CREDENTIAL_TYPES);

/** Approval, publication and lifecycle of an Ustad (PRD §6, §7, §17). */
@Injectable()
export class ApprovalUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teachers: TeacherRepository,
    private readonly applications: ApplicationRepository,
    private readonly identity: IdentityFacade,
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  /** `POST /admin/teachers/:id/approve`: rank and rates, then the Ustad must accept the agreement. */
  async approve(
    actor: Actor,
    teacherId: string,
    body: ApproveTeacherBody,
  ): Promise<AdminTeacherView> {
    const teacher = await this.teachers.findById(teacherId);
    if (!teacher) {
      throw teacherNotFound();
    }
    const application = await this.applications.findLatestForTeacher(teacherId);
    if (!application) {
      throw new NotFoundError('application-not-found', 'This Ustad has no application.');
    }
    const to = planApplicationTransition(application.status, 'approve');
    const interview = application.interviews.find(
      (candidate) =>
        candidate.status === InterviewStatus.COMPLETED && candidate.assessment !== null,
    );
    const assessment = interview?.assessment ?? null;
    const blockers = approvalBlockers({
      status: application.status,
      assessment,
      checks: new Map(application.verificationChecks.map((check) => [check.type, check.result])),
    });
    if (blockers.length > 0 || !assessment) {
      throw new InvalidStateError('approval-blocked', 'This Ustad cannot be approved yet.', {
        blockers,
      });
    }
    const overridden = body.rank !== undefined && body.rank !== assessment.rank;
    if (overridden && !body.rankOverrideReason) {
      throw new InvalidInputError(
        'rank-override-reason-required',
        'Give a reason for changing the rank.',
      );
    }
    const rank = body.rank ?? assessment.rank;
    const documents = application.teacher.documents;
    const fileOf = (type: DocumentType) =>
      documents.find((document) => document.type === type)?.fileId ?? null;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const changed = await this.applications.updateIfStatus(
        application.id,
        [application.status],
        { status: to, decidedById: actor.userId, decidedAt: now, decisionReason: null },
        tx,
      );
      if (!changed) {
        throw new ConflictError(
          'application-changed',
          'The application changed meanwhile. Reload and try again.',
        );
      }
      await tx.qualification.updateMany({
        where: { teacherId, verifiedAt: null },
        data: { verifiedAt: now, verifiedById: actor.userId },
      });
      await this.mustTransition(
        teacher,
        ['APPLICANT'],
        {
          status: 'PENDING_AGREEMENT',
          displayName: application.displayName,
          gender: application.gender,
          headline: application.headline,
          bio: application.bio,
          yearsExperience: application.yearsExperience,
          languages: application.languages,
          specializations: application.specializations,
          ageGroups: application.ageGroups,
          timezone: application.timezone,
          credentials: [
            ...new Set(
              application.teacher.qualifications
                .map((q) => q.type)
                .filter((type) => CREDENTIALS.has(type)),
            ),
          ],
          photoFileId: fileOf(DocumentType.PHOTO),
          introVideoFileId: fileOf(DocumentType.INTRO_VIDEO),
          rank,
          hourlyRateMinor: body.hourlyRateMinor ?? null,
          monthlyRateMinor: body.monthlyRateMinor ?? null,
          offersTrial: body.offersTrial,
          statusReason: null,
          approvedAt: now,
          approvedById: actor.userId,
        },
        tx,
      );
      await tx.teacherRankRecord.create({
        data: {
          teacherId,
          rank: assessment.rank,
          scoreHundredths: assessment.scoreHundredths,
          source: 'INTERVIEW',
          assignedById: assessment.assessedById,
        },
      });
      if (overridden) {
        await tx.teacherRankRecord.create({
          data: {
            teacherId,
            rank,
            source: 'ADMIN_OVERRIDE',
            reason: body.rankOverrideReason ?? null,
            assignedById: actor.userId,
          },
        });
      }
      await this.identity.grantRole(teacher.userId, Role.Ustad, actor.userId, tx);
      await this.record(actor, 'teacher.approved', teacherId, tx, {
        applicationId: application.id,
        rank,
        hourlyRateMinor: body.hourlyRateMinor ?? null,
        monthlyRateMinor: body.monthlyRateMinor ?? null,
      });
      await this.events.publish(tx, 'teacher.approved', { teacherId, userId: teacher.userId });
    });
    return toAdminTeacher(await this.reload(teacherId));
  }

  /**
   * Suspend, reinstate or deactivate (PRD §6, §17, §20). SUSPENDED and
   * DEACTIVATED take effect at once through teacher.status_changed: joins are
   * refused, future classes are cancelled, pending requests are declined and
   * families and staff are told. `safeguarding` marks an emergency suspension
   * pending a child-safety investigation.
   */
  async changeStatus(
    actor: Actor,
    teacherId: string,
    action: TeacherAction,
    reason?: string,
    options: { safeguarding?: boolean } = {},
  ): Promise<AdminTeacherView> {
    const teacher = await this.teachers.findById(teacherId);
    if (!teacher) {
      throw teacherNotFound();
    }
    const to = planTeacherTransition(teacher.status, action, teacher.agreementAcceptedAt !== null);
    const safeguarding = options.safeguarding === true;
    await this.prisma.$transaction(async (tx) => {
      await this.mustTransition(
        teacher,
        [teacher.status],
        { status: to, statusReason: reason ?? null },
        tx,
      );
      await this.record(
        actor,
        safeguarding ? 'teacher.safeguarding_suspended' : `teacher.${action}d`,
        teacherId,
        tx,
        reason ? { reason, from: teacher.status } : { from: teacher.status },
      );
      await this.events.publish(tx, 'teacher.status_changed', {
        teacherId,
        userId: teacher.userId,
        from: teacher.status,
        to: to as Exclude<TeacherStatus, 'APPLICANT'>,
        reason: reason ?? null,
        safeguarding,
        actorId: actor.userId,
      });
    });
    return toAdminTeacher(await this.reload(teacherId));
  }

  async getOwn(actor: Actor): Promise<OwnTeacherProfile> {
    const teacher = await this.ownProfile(actor);
    return toOwnProfile(teacher, await this.settings.get('legal.teacherAgreementVersion'));
  }

  /** The approved Ustad accepts the teacher agreement; the profile is then published. */
  async acceptAgreement(actor: Actor, client: ClientMeta): Promise<OwnTeacherProfile> {
    const teacher = await this.ownProfile(actor);
    if (teacher.status !== 'PENDING_AGREEMENT') {
      throw new InvalidStateError(
        'agreement-not-pending',
        'There is no agreement waiting for you.',
        {
          status: teacher.status,
        },
      );
    }
    const version = await this.settings.get('legal.teacherAgreementVersion');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.mustTransition(
        teacher,
        ['PENDING_AGREEMENT'],
        { status: 'ACTIVE', agreementAcceptedAt: now, publishedAt: now },
        tx,
      );
      await this.identity.recordConsents(
        [
          {
            subjectUserId: actor.userId,
            grantedById: actor.userId,
            type: 'TEACHER_AGREEMENT',
            version,
            ...client,
          },
        ],
        tx,
      );
      await this.record(actor, 'teacher.published', teacher.id, tx, { agreementVersion: version });
    });
    return this.getOwn(actor);
  }

  /** Fields an Ustad may change without approval; pausing bookings keeps confirmed classes (PRD §7). */
  async updateOwn(actor: Actor, body: UpdateOwnProfileBody): Promise<OwnTeacherProfile> {
    const teacher = await this.ownProfile(actor);
    if (teacher.status === 'APPLICANT' || teacher.status === 'DEACTIVATED') {
      throw new InvalidStateError('teacher-not-approved', 'Your profile cannot be changed now.');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.mustTransition(teacher, [teacher.status], body, tx);
      if (
        body.acceptingBookings !== undefined &&
        body.acceptingBookings !== teacher.acceptingBookings
      ) {
        await this.record(
          actor,
          body.acceptingBookings ? 'teacher.bookings_resumed' : 'teacher.bookings_paused',
          teacher.id,
          tx,
        );
      }
    });
    return this.getOwn(actor);
  }

  private async ownProfile(actor: Actor): Promise<TeacherProfile> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    return teacher;
  }

  private async mustTransition(
    teacher: TeacherProfile,
    from: readonly TeacherStatus[],
    data: Prisma.TeacherProfileUncheckedUpdateManyInput,
    tx: Tx,
  ): Promise<void> {
    if (!(await this.teachers.updateIfStatus(teacher.id, from, data, tx))) {
      throw new ConflictError(
        'teacher-changed',
        'The profile changed meanwhile. Reload and try again.',
      );
    }
  }

  private async reload(teacherId: string): Promise<TeacherProfile> {
    const teacher = await this.teachers.findById(teacherId);
    if (!teacher) {
      throw teacherNotFound();
    }
    return teacher;
  }

  private record(
    actor: Actor,
    action: string,
    teacherId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.userId,
        action,
        entityType: 'teacher',
        entityId: teacherId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}
