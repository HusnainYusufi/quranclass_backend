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
import {
  type ApplicationStatus,
  type DocumentStatus,
  type Prisma,
  VerificationType,
  type VerificationResult,
} from '../../../generated/prisma/client.js';
import { FieldEncryption } from '../../../infrastructure/crypto/field-encryption.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';
import { reapplyAvailableFrom } from '../domain/application-policies.js';
import { planApplicationTransition, REVIEWABLE_STATUSES } from '../domain/application-status.js';
import { scoreInterview } from '../domain/interview-scoring.js';
import {
  ApplicationRepository,
  type FullApplication,
} from '../infrastructure/application.repository.js';
import type {
  InterviewAssessmentBody,
  InterviewView,
  ScheduleInterviewBody,
} from '../teachers.contracts.js';
import { toInterviewView } from './views.js';

const DOCUMENT_URL_TTL_SECONDS = 5 * 60;

/** Staff side of the application workflow (PRD §6): review, checks, interviews, rejection. */
@Injectable()
export class ReviewUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly applications: ApplicationRepository,
    private readonly identity: IdentityFacade,
    private readonly storage: StorageFacade,
    private readonly settings: SettingsFacade,
    private readonly crypto: FieldEncryption,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  async startReview(actor: Actor, id: string): Promise<void> {
    const application = await this.load(id);
    const to = planApplicationTransition(application.status, 'startReview');
    await this.prisma.$transaction(async (tx) => {
      await this.transition(
        application,
        to,
        { reviewerId: actor.userId, reviewStartedAt: new Date() },
        tx,
      );
      await this.applications.ensureChecks(id, Object.values(VerificationType), tx);
      await this.record(actor, 'teacher_application.review_started', id, tx);
    });
  }

  async requestDocuments(actor: Actor, id: string, note: string): Promise<void> {
    const application = await this.load(id);
    const to = planApplicationTransition(application.status, 'requestDocuments');
    await this.prisma.$transaction(async (tx) => {
      await this.transition(application, to, { documentsRequestNote: note }, tx);
      await this.record(actor, 'teacher_application.documents_requested', id, tx, { note });
      await this.events.publish(tx, 'teacher_application.documents_requested', {
        applicationId: id,
        userId: application.userId,
        note,
      });
    });
  }

  async recordCheck(
    actor: Actor,
    id: string,
    type: VerificationType,
    result: VerificationResult,
    notes: string | undefined,
  ): Promise<void> {
    const application = await this.loadReviewable(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.verificationCheck.upsert({
        where: { applicationId_type: { applicationId: application.id, type } },
        create: {
          applicationId: application.id,
          type,
          result,
          notes: notes ?? null,
          checkedById: actor.userId,
          checkedAt: new Date(),
        },
        update: { result, notes: notes ?? null, checkedById: actor.userId, checkedAt: new Date() },
      });
      await this.record(actor, 'teacher_application.check_recorded', id, tx, { type, result });
    });
  }

  async reviewDocument(
    actor: Actor,
    id: string,
    documentId: string,
    status: Extract<DocumentStatus, 'ACCEPTED' | 'REJECTED'>,
    note: string | undefined,
  ): Promise<void> {
    const application = await this.loadReviewable(id);
    const document = application.teacher.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      throw new NotFoundError('document-not-found', 'The document does not exist.');
    }
    if (status === 'ACCEPTED' && document.file.status !== 'CLEAN') {
      throw new InvalidStateError(
        'file-not-scanned',
        'The file has not passed the malware scan yet.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.teacherDocument.update({
        where: { id: documentId },
        data: {
          status,
          reviewNote: note ?? null,
          reviewedById: actor.userId,
          reviewedAt: new Date(),
        },
      });
      await this.record(actor, 'teacher_document.reviewed', id, tx, { documentId, status });
    });
  }

  async reject(actor: Actor, id: string, reason: string): Promise<void> {
    const application = await this.load(id);
    const to = planApplicationTransition(application.status, 'reject');
    const decidedAt = new Date();
    const reapplyFrom = reapplyAvailableFrom(
      { status: 'REJECTED', decidedAt },
      await this.settings.get('teachers.reapplicationDays'),
    );
    await this.prisma.$transaction(async (tx) => {
      await this.transition(
        application,
        to,
        { decisionReason: reason, decidedById: actor.userId, decidedAt },
        tx,
      );
      const cancelled = await tx.interview.updateManyAndReturn({
        where: { applicationId: id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelReason: 'Application rejected' },
      });
      await this.record(actor, 'teacher_application.rejected', id, tx, { reason });
      await this.events.publish(tx, 'teacher_application.rejected', {
        applicationId: id,
        userId: application.userId,
        reason,
        reapplyAvailableFrom: (reapplyFrom ?? decidedAt).toISOString(),
      });
      for (const interview of cancelled) {
        await this.events.publish(tx, 'interview.cancelled', {
          interviewId: interview.id,
          applicationId: id,
          applicantUserId: application.userId,
          interviewerId: interview.interviewerId,
          scheduledAt: interview.scheduledAt.toISOString(),
          reason: 'Application rejected',
          noShow: false,
          byRejection: true,
        });
      }
    });
  }

  /** Audited access to an identity or qualification document (PRD §28). */
  async documentUrl(actor: Actor, id: string, documentId: string): Promise<string> {
    const application = await this.load(id);
    const document = application.teacher.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      throw new NotFoundError('document-not-found', 'The document does not exist.');
    }
    const url = await this.storage.downloadUrl(document.fileId, DOCUMENT_URL_TTL_SECONDS, true);
    await this.record(actor, 'teacher_document.viewed', id, this.prisma, {
      documentId,
      type: document.type,
    });
    return url;
  }

  /** Audited reveal of the full CNIC number. */
  async revealCnic(actor: Actor, id: string): Promise<string> {
    const application = await this.load(id);
    if (!application.cnicCiphertext) {
      throw new NotFoundError('cnic-not-provided', 'The applicant has not entered a CNIC.');
    }
    const cnic = this.crypto.decrypt(application.cnicCiphertext);
    await this.record(actor, 'teacher_application.cnic_viewed', id, this.prisma);
    return cnic;
  }

  async scheduleInterview(actor: Actor, body: ScheduleInterviewBody): Promise<InterviewView> {
    const application = await this.load(body.applicationId);
    const to = planApplicationTransition(application.status, 'scheduleInterview');
    if (!(await this.identity.hasPermission(body.interviewerId, Permission.InterviewsManage))) {
      throw new InvalidInputError(
        'interviewer-not-allowed',
        'The interviewer must be staff who conduct interviews.',
      );
    }
    const interview = await this.prisma.$transaction(async (tx) => {
      await this.transition(application, to, {}, tx);
      const created = await tx.interview.create({
        data: {
          applicationId: application.id,
          interviewerId: body.interviewerId,
          scheduledAt: body.scheduledAt,
          durationMinutes: body.durationMinutes,
          mode: body.mode,
          meetingUrl: body.mode === 'EXTERNAL_LINK' ? (body.meetingUrl ?? null) : null,
          location: body.mode === 'IN_PERSON' ? (body.location ?? null) : null,
          // The invitation is the event below, delivered with this transaction.
          invitationSentAt: new Date(),
          createdById: actor.userId,
        },
        include: { assessment: true },
      });
      await this.record(actor, 'interview.scheduled', application.id, tx, {
        interviewId: created.id,
        scheduledAt: body.scheduledAt.toISOString(),
      });
      await this.events.publish(tx, 'interview.scheduled', {
        interviewId: created.id,
        applicationId: application.id,
        applicantUserId: application.userId,
        interviewerId: body.interviewerId,
        scheduledAt: body.scheduledAt.toISOString(),
        durationMinutes: created.durationMinutes,
        mode: created.mode,
        meetingUrl: created.meetingUrl,
        location: created.location,
      });
      return created;
    });
    return toInterviewView(interview);
  }

  async cancelInterview(actor: Actor, interviewId: string, reason: string): Promise<InterviewView> {
    return this.endScheduledInterview(actor, interviewId, reason, false);
  }

  /**
   * The applicant did not come (status NO_SHOW). Like a cancellation, the
   * application goes back to review, so staff can reschedule or reject.
   */
  async markNoShow(actor: Actor, interviewId: string, note?: string): Promise<InterviewView> {
    const interview = await this.loadScheduledInterview(interviewId);
    if (interview.scheduledAt > new Date()) {
      throw new InvalidStateError(
        'interview-not-started',
        'An interview can be marked as missed only after its start time.',
      );
    }
    if (
      interview.interviewerId !== actor.userId &&
      !actor.permissions.has(Permission.TeachersApprove) &&
      !actor.permissions.has(Permission.InterviewsManage)
    ) {
      throw new ForbiddenError(
        'not-the-interviewer',
        'Only the assigned interviewer can mark this interview as missed.',
      );
    }
    return this.endScheduledInterview(actor, interviewId, note ?? 'Applicant did not attend', true);
  }

  private async endScheduledInterview(
    actor: Actor,
    interviewId: string,
    reason: string,
    noShow: boolean,
  ): Promise<InterviewView> {
    const interview = await this.loadScheduledInterview(interviewId);
    const application = await this.load(interview.applicationId);
    const to = planApplicationTransition(application.status, 'cancelInterview');
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.interview.update({
        where: { id: interviewId },
        data: { status: noShow ? 'NO_SHOW' : 'CANCELLED', cancelReason: reason },
        include: { assessment: true },
      });
      await this.transition(application, to, {}, tx);
      await this.record(
        actor,
        noShow ? 'interview.no_show' : 'interview.cancelled',
        application.id,
        tx,
        { interviewId, reason },
      );
      await this.events.publish(tx, 'interview.cancelled', {
        interviewId,
        applicationId: application.id,
        applicantUserId: application.userId,
        interviewerId: interview.interviewerId,
        scheduledAt: interview.scheduledAt.toISOString(),
        reason,
        noShow,
        byRejection: false,
      });
      return result;
    });
    return toInterviewView(updated);
  }

  /** The assigned interviewer (or an approver) records the scores (PRD §6). */
  async submitAssessment(
    actor: Actor,
    interviewId: string,
    body: InterviewAssessmentBody,
  ): Promise<InterviewView> {
    const interview = await this.loadScheduledInterview(interviewId);
    if (
      interview.interviewerId !== actor.userId &&
      !actor.permissions.has(Permission.TeachersApprove)
    ) {
      throw new ForbiddenError(
        'not-the-interviewer',
        'Only the assigned interviewer can submit this assessment.',
      );
    }
    const application = await this.load(interview.applicationId);
    const to = planApplicationTransition(application.status, 'completeInterview');
    const scoring = await this.settings.get('teachers.interviewScoring');
    const { scoreHundredths, rank } = scoreInterview(body, scoring);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.interviewAssessment.create({
        data: {
          interviewId,
          recitation: body.recitation,
          tajweed: body.tajweed,
          teaching: body.teaching,
          communication: body.communication,
          experience: body.experience,
          professionalism: body.professionalism,
          technical: body.technical,
          scoring: scoring as unknown as Prisma.InputJsonValue,
          scoreHundredths,
          rank,
          safeguardingPassed: body.safeguardingPassed,
          criticalFailure: body.criticalFailure,
          criticalFailureNote: body.criticalFailureNote ?? null,
          recommendation: body.recommendation,
          notes: body.notes ?? null,
          assessedById: actor.userId,
        },
      });
      const result = await tx.interview.update({
        where: { id: interviewId },
        data: { status: 'COMPLETED' },
        include: { assessment: true },
      });
      await this.transition(application, to, {}, tx);
      await this.record(actor, 'interview.assessed', application.id, tx, {
        interviewId,
        scoreHundredths,
        rank,
        recommendation: body.recommendation,
      });
      return result;
    });
    return toInterviewView(updated);
  }

  private async load(id: string): Promise<FullApplication> {
    const application = await this.applications.findFull(id);
    // Drafts are private to the applicant until submitted, documents and CNIC included.
    if (!application || application.status === 'DRAFT') {
      throw new NotFoundError('application-not-found', 'The application does not exist.');
    }
    return application;
  }

  private async loadReviewable(id: string): Promise<FullApplication> {
    const application = await this.load(id);
    if (!REVIEWABLE_STATUSES.includes(application.status)) {
      throw new InvalidStateError('application-not-in-review', 'Start the review first.', {
        status: application.status,
      });
    }
    return application;
  }

  private async loadScheduledInterview(interviewId: string) {
    const interview = await this.prisma.interview.findUnique({ where: { id: interviewId } });
    if (!interview) {
      throw new NotFoundError('interview-not-found', 'The interview does not exist.');
    }
    if (interview.status !== 'SCHEDULED') {
      throw new InvalidStateError(
        'interview-not-scheduled',
        'This interview is no longer scheduled.',
        {
          status: interview.status,
        },
      );
    }
    return interview;
  }

  private async transition(
    application: FullApplication,
    to: ApplicationStatus,
    data: Prisma.TeacherApplicationUncheckedUpdateManyInput,
    tx: Tx,
  ): Promise<void> {
    const changed = await this.applications.updateIfStatus(
      application.id,
      [application.status],
      { ...data, status: to },
      tx,
    );
    if (!changed) {
      throw new ConflictError(
        'application-changed',
        'The application changed meanwhile. Reload and try again.',
      );
    }
  }

  private record(
    actor: Actor,
    action: string,
    applicationId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.userId,
        action,
        entityType: 'teacher_application',
        entityId: applicationId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}
