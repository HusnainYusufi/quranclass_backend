import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { ConflictError, NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Env } from '../../../config/env.js';
import type { Certificate, Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { NumberSequences } from '../../../infrastructure/numbering/number-sequences.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { StudentsFacade } from '../../students/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import {
  assertApprovable,
  type CertificateAction,
  planCertificateTransition,
} from '../domain/certificate-policy.js';
import { LearningRepository } from '../infrastructure/learning.repository.js';
import type {
  AdminCertificateListQuery,
  ApproveCertificateBody,
  CertificateVerification,
  CertificateView,
  RequestCertificateBody,
} from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';
import { toCertificateView } from './views.js';
import { normalizeVerificationCode } from '../domain/verification-code.js';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const CODE_LENGTH = 10;
const MAX_CODE_ATTEMPTS = 3;

/** Unguessable public verification code: 10 base32 characters (50 bits). */
export function newVerificationCode(): string {
  return [...randomBytes(CODE_LENGTH)].map((byte) => BASE32[byte % 32]).join('');
}

/** Certificates with a unique number and a public QR verification link (PRD §15). */
@Injectable()
export class CertificateUseCases {
  private readonly portalUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LearningRepository,
    private readonly access: LearningAccess,
    private readonly students: StudentsFacade,
    private readonly teachers: TeachersFacade,
    private readonly numbers: NumberSequences,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    config: ConfigService<Env, true>,
  ) {
    this.portalUrl = config.get('PORTAL_URL', { infer: true });
  }

  /** Requested by the learner's Ustad or by academic staff; never issued without approval. */
  async request(actor: Actor, body: RequestCertificateBody): Promise<CertificateView> {
    let teacherId: string | null = null;
    if (
      !this.access.hasStaff(actor, Permission.CertificatesApprove, Permission.AssessmentsReview)
    ) {
      teacherId = (await this.access.teacherOfStudent(actor, body.studentId)).id;
    }
    const students = await this.students.findSummaries([body.studentId]);
    if (!students.has(body.studentId)) {
      throw new NotFoundError('student-not-found', 'The learner does not exist.');
    }
    for (let attempt = 1; ; attempt += 1) {
      try {
        const id = await this.prisma.$transaction(async (tx) => {
          const certificate = await tx.certificate.create({
            data: {
              number: await this.numbers.yearly(tx, 'CERT'),
              verificationCode: newVerificationCode(),
              studentId: body.studentId,
              teacherId,
              kind: body.kind,
              title: body.title,
              ...(body.details ? { details: body.details } : {}),
              requestedById: actor.userId,
            },
          });
          await this.record(actor, 'certificate.requested', certificate.id, tx, {
            kind: body.kind,
            studentId: body.studentId,
          });
          return certificate.id;
        });
        return this.view(id);
      } catch (error) {
        // A verification-code collision is astronomically rare; retry with a new code.
        if (!isUniqueViolation(error) || attempt >= MAX_CODE_ATTEMPTS) {
          throw error;
        }
      }
    }
  }

  async approve(actor: Actor, id: string, body: ApproveCertificateBody): Promise<CertificateView> {
    const certificate = await this.load(id);
    const to = planCertificateTransition(certificate.status, 'approve');
    assertApprovable({
      kind: certificate.kind,
      requestedById: certificate.requestedById,
      approverId: actor.userId,
      academicAssessment: body.academicAssessment,
    });
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.mustTransition(tx, certificate, {
        status: to,
        approvedById: actor.userId,
        approvedAt: now,
        issuedAt: now,
        ...(body.academicAssessment
          ? { details: { ...detailsOf(certificate), academicAssessment: body.academicAssessment } }
          : {}),
      });
      await this.record(actor, 'certificate.issued', id, tx, { kind: certificate.kind });
      await this.events.publish(tx, 'certificate.issued', {
        certificateId: id,
        studentId: certificate.studentId,
      });
    });
    return this.view(id);
  }

  async reject(actor: Actor, id: string, reason: string): Promise<CertificateView> {
    return this.close(actor, id, 'reject', reason);
  }

  async revoke(actor: Actor, id: string, reason: string): Promise<CertificateView> {
    return this.close(actor, id, 'revoke', reason);
  }

  async get(actor: Actor, id: string): Promise<CertificateView> {
    const certificate = await this.repository.findCertificate(id);
    if (!certificate) {
      throw certificateNotFound();
    }
    if (!this.access.hasStaff(actor, Permission.CertificatesApprove)) {
      await this.access.forStudent(actor, certificate.studentId).catch(() => {
        throw certificateNotFound();
      });
    }
    return (await this.views([certificate]))[0] as CertificateView;
  }

  async listForStudent(
    actor: Actor,
    studentId: string,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<Page<CertificateView>> {
    await this.access.forStudent(actor, studentId);
    return this.page({ studentId }, query);
  }

  adminList(query: AdminCertificateListQuery): Promise<Page<CertificateView>> {
    return this.page(
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.studentId ? { studentId: query.studentId } : {}),
      },
      query,
    );
  }

  /** Public QR verification: issued or revoked certificates only, minimal data. */
  async verify(code: string): Promise<CertificateVerification> {
    const normalized = normalizeVerificationCode(code);
    const certificate = normalized ? await this.repository.findCertificateByCode(normalized) : null;
    if (!certificate || (certificate.status !== 'ISSUED' && certificate.status !== 'REVOKED')) {
      throw certificateNotFound();
    }
    const { studentName, teacherName } = await this.names(certificate);
    return {
      number: certificate.number,
      studentName,
      teacherName,
      kind: certificate.kind,
      title: certificate.title,
      status: certificate.status,
      issuedAt: certificate.issuedAt,
      revokedAt: certificate.revokedAt,
    };
  }

  private async close(
    actor: Actor,
    id: string,
    action: Extract<CertificateAction, 'reject' | 'revoke'>,
    reason: string,
  ): Promise<CertificateView> {
    const certificate = await this.load(id);
    const to = planCertificateTransition(certificate.status, action);
    await this.prisma.$transaction(async (tx) => {
      await this.mustTransition(
        tx,
        certificate,
        action === 'revoke'
          ? { status: to, revokedAt: new Date(), revokeReason: reason }
          : {
              status: to,
              rejectionReason: reason,
              // Kept for clients that read details.rejectionReason.
              details: { ...detailsOf(certificate), rejectionReason: reason },
            },
      );
      await this.record(
        actor,
        `certificate.${action === 'revoke' ? 'revoked' : 'rejected'}`,
        id,
        tx,
        {
          reason,
        },
      );
    });
    return this.view(id);
  }

  private async mustTransition(
    tx: Tx,
    certificate: Certificate,
    data: Prisma.CertificateUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await tx.certificate.updateMany({
      where: { id: certificate.id, status: certificate.status },
      data,
    });
    if (count !== 1) {
      throw new ConflictError(
        'certificate-changed',
        'The certificate changed meanwhile. Reload and try again.',
      );
    }
  }

  private async page(
    where: Prisma.CertificateWhereInput,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<Page<CertificateView>> {
    const rows = await this.repository.listCertificates(where, query.cursor, query.limit);
    const page = toPage(rows, query.limit);
    return { items: await this.views(page.items), nextCursor: page.nextCursor };
  }

  private async load(id: string): Promise<Certificate> {
    const certificate = await this.repository.findCertificate(id);
    if (!certificate) {
      throw certificateNotFound();
    }
    return certificate;
  }

  private async view(id: string): Promise<CertificateView> {
    return (await this.views([await this.load(id)]))[0] as CertificateView;
  }

  private async views(certificates: readonly Certificate[]): Promise<CertificateView[]> {
    const [students, teachers] = await Promise.all([
      this.students.findSummaries(certificates.map((c) => c.studentId)),
      this.teachers.findSummaries(
        certificates.map((c) => c.teacherId).filter((id): id is string => id !== null),
      ),
    ]);
    return certificates.map((certificate) =>
      toCertificateView(
        certificate,
        {
          studentName: students.get(certificate.studentId)?.fullName ?? '',
          teacherName: certificate.teacherId
            ? (teachers.get(certificate.teacherId)?.displayName ?? null)
            : null,
        },
        this.portalUrl,
      ),
    );
  }

  private async names(certificate: Certificate) {
    const [view] = await this.views([certificate]);
    return { studentName: view?.studentName ?? '', teacherName: view?.teacherName ?? null };
  }

  private record(
    actor: Actor,
    action: string,
    certificateId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.userId,
        action,
        entityType: 'certificate',
        entityId: certificateId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}

function detailsOf(certificate: Certificate): Record<string, Prisma.InputJsonValue> {
  const details = certificate.details;
  return details && typeof details === 'object' && !Array.isArray(details)
    ? (details as Record<string, Prisma.InputJsonValue>)
    : {};
}

function certificateNotFound(): NotFoundError {
  return new NotFoundError('certificate-not-found', 'The certificate does not exist.');
}
