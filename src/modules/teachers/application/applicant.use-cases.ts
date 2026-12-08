import { Injectable, Logger } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import { DocumentType, FilePurpose, type Prisma } from '../../../generated/prisma/client.js';
import { FieldEncryption } from '../../../infrastructure/crypto/field-encryption.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import {
  SecurityEvents,
  SecurityEventType,
} from '../../../infrastructure/security/security-events.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';
import {
  EDITABLE_STATUSES,
  OPEN_STATUSES,
  planApplicationTransition,
} from '../domain/application-status.js';
import { missingForSubmission, reapplyAvailableFrom } from '../domain/application-policies.js';
import {
  ApplicationRepository,
  type FullApplication,
} from '../infrastructure/application.repository.js';
import { TeacherRepository } from '../infrastructure/teacher.repository.js';
import type {
  AddQualificationBody,
  ApplicationView,
  AttachDocumentBody,
  OwnApplicationView,
  PayoutAccountBody,
  StartApplicationBody,
  UpdateApplicationBody,
} from '../teachers.contracts.js';
import { toApplicationView } from './views.js';

const MAX_DOCUMENTS = 20;
const MAX_QUALIFICATIONS = 20;
/** Document types an application holds at most one of; a new upload replaces the old one. */
const SINGLE_DOCUMENTS: ReadonlySet<DocumentType> = new Set([
  DocumentType.PHOTO,
  DocumentType.CNIC_FRONT,
  DocumentType.CNIC_BACK,
  DocumentType.INTRO_VIDEO,
]);

export const CNIC_INDEX_PURPOSE = 'cnic';

/** The "Become an Ustad" journey (PRD §6), from draft to submission. */
@Injectable()
export class ApplicantUseCases {
  private readonly logger = new Logger(ApplicantUseCases.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly applications: ApplicationRepository,
    private readonly teachers: TeacherRepository,
    private readonly identity: IdentityFacade,
    private readonly storage: StorageFacade,
    private readonly settings: SettingsFacade,
    private readonly crypto: FieldEncryption,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
    private readonly security: SecurityEvents,
  ) {}

  async start(actor: Actor, body: StartApplicationBody): Promise<ApplicationView> {
    const user = await this.identity.findUser(actor.userId);
    if (!user?.onboardedAt) {
      throw new InvalidStateError('onboarding-required', 'Complete sign-up before applying.');
    }
    const existing = await this.teachers.findByUserId(actor.userId);
    if (existing) {
      if (existing.status === 'DEACTIVATED') {
        throw new ForbiddenError('teacher-deactivated', 'This Ustad account is deactivated.');
      }
      if (existing.status !== 'APPLICANT') {
        throw new ConflictError('already-teacher', 'You are already an approved Ustad.');
      }
      const open = await this.applications.findOpenForTeacher(existing.id, OPEN_STATUSES);
      if (open) {
        throw new ConflictError(
          'application-open',
          'You already have an application in progress.',
          {
            applicationId: open.id,
          },
        );
      }
      const rejected = await this.applications.findLastRejected(existing.id);
      if (rejected?.decidedAt) {
        const days = await this.settings.get('teachers.reapplicationDays');
        const availableFrom = reapplyAvailableFrom(rejected, days);
        if (availableFrom && availableFrom > new Date()) {
          throw new InvalidStateError('reapplication-too-soon', 'You cannot apply again yet.', {
            availableFrom: availableFrom.toISOString(),
          });
        }
      }
    }

    const applicationId = await this.prisma.$transaction(async (tx) => {
      const teacher = await this.teachers.upsertApplicant(
        actor.userId,
        body.displayName,
        body.gender,
        tx,
      );
      const application = await this.applications.create(
        {
          teacherId: teacher.id,
          userId: actor.userId,
          displayName: body.displayName,
          gender: body.gender,
          dateOfBirth: user.dateOfBirth,
          city: user.city,
          country: user.country,
          timezone: user.timezone,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'teacher_application.started',
          entityType: 'teacher_application',
          entityId: application.id,
        },
        tx,
      );
      return application.id;
    });
    return this.view(applicationId);
  }

  async getMine(actor: Actor): Promise<OwnApplicationView> {
    const application = await this.applications.findLatestForUser(actor.userId);
    if (!application) {
      throw new NotFoundError('application-not-found', 'You have not started an application.');
    }
    const availableFrom =
      application.status === 'REJECTED'
        ? reapplyAvailableFrom(application, await this.settings.get('teachers.reapplicationDays'))
        : null;
    return {
      ...toApplicationView(application),
      reapplyAvailableFrom: availableFrom?.toISOString() ?? null,
    };
  }

  async update(actor: Actor, id: string, body: UpdateApplicationBody): Promise<ApplicationView> {
    const application = await this.editable(actor, id);
    const { cnic, references, ...fields } = body;
    const data: Prisma.TeacherApplicationUncheckedUpdateManyInput = { ...fields };
    if (cnic !== undefined) {
      data.cnicCiphertext = this.crypto.encrypt(cnic);
      data.cnicLast4 = cnic.slice(-4);
      data.cnicIndex = this.crypto.blindIndex(CNIC_INDEX_PURPOSE, cnic);
    }
    if (references !== undefined) {
      data.references = references as Prisma.InputJsonValue;
    }
    await this.prisma.$transaction(async (tx) => {
      await this.mustUpdate(application.id, application.status, data, tx);
      if (body.displayName !== undefined || body.gender !== undefined) {
        await tx.teacherProfile.updateMany({
          where: { id: application.teacherId, status: 'APPLICANT' },
          data: {
            ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
            ...(body.gender !== undefined ? { gender: body.gender } : {}),
          },
        });
      }
    });
    return this.view(application.id);
  }

  async addQualification(
    actor: Actor,
    id: string,
    body: AddQualificationBody,
  ): Promise<ApplicationView> {
    const application = await this.editable(actor, id);
    if (application.teacher.qualifications.length >= MAX_QUALIFICATIONS) {
      throw new InvalidInputError(
        'too-many-qualifications',
        `Add up to ${MAX_QUALIFICATIONS} qualifications.`,
      );
    }
    if (body.documentId !== undefined) {
      const document = application.teacher.documents.find(
        (candidate) => candidate.id === body.documentId,
      );
      if (!document || document.type !== DocumentType.CERTIFICATE) {
        throw new InvalidInputError(
          'certificate-not-found',
          'Attach the certificate document first.',
        );
      }
    }
    await this.prisma.qualification.create({
      data: {
        teacherId: application.teacherId,
        type: body.type,
        title: body.title,
        institution: body.institution ?? null,
        year: body.year ?? null,
        documentId: body.documentId ?? null,
      },
    });
    return this.view(application.id);
  }

  async removeQualification(
    actor: Actor,
    id: string,
    qualificationId: string,
  ): Promise<ApplicationView> {
    const application = await this.editable(actor, id);
    const removed = await this.prisma.qualification.deleteMany({
      where: { id: qualificationId, teacherId: application.teacherId, verifiedAt: null },
    });
    if (removed.count === 0) {
      throw new NotFoundError(
        'qualification-not-found',
        'The qualification does not exist or is verified.',
      );
    }
    return this.view(application.id);
  }

  async attachDocument(
    actor: Actor,
    id: string,
    body: AttachDocumentBody,
  ): Promise<ApplicationView> {
    const application = await this.editable(actor, id);
    const file = await this.storage.requireAttachable(
      body.fileId,
      actor.userId,
      FilePurpose.TEACHER_DOCUMENT,
    );
    const isVideo = file.contentType.startsWith('video/');
    const isImage = file.contentType.startsWith('image/');
    if (
      (body.type === DocumentType.INTRO_VIDEO) !== isVideo ||
      (body.type === DocumentType.PHOTO && !isImage)
    ) {
      throw new InvalidInputError(
        'document-wrong-format',
        'This file type does not fit the document.',
      );
    }
    const documents = application.teacher.documents;
    const replaced = SINGLE_DOCUMENTS.has(body.type)
      ? documents.filter((document) => document.type === body.type)
      : [];
    if (replaced.some((document) => document.status === 'ACCEPTED')) {
      throw new InvalidStateError('document-accepted', 'An accepted document cannot be replaced.');
    }
    if (documents.length - replaced.length >= MAX_DOCUMENTS) {
      throw new InvalidInputError('too-many-documents', `Attach up to ${MAX_DOCUMENTS} documents.`);
    }
    await this.prisma.$transaction(async (tx) => {
      if (replaced.length > 0) {
        await tx.teacherDocument.deleteMany({
          where: { id: { in: replaced.map((document) => document.id) } },
        });
      }
      await tx.teacherDocument.create({
        data: { teacherId: application.teacherId, type: body.type, fileId: file.id },
      });
    });
    return this.view(application.id);
  }

  async removeDocument(actor: Actor, id: string, documentId: string): Promise<ApplicationView> {
    const application = await this.editable(actor, id);
    const removed = await this.prisma.teacherDocument.deleteMany({
      where: { id: documentId, teacherId: application.teacherId, status: { not: 'ACCEPTED' } },
    });
    if (removed.count === 0) {
      throw new NotFoundError('document-not-found', 'The document does not exist or is accepted.');
    }
    return this.view(application.id);
  }

  async setPayoutAccount(
    actor: Actor,
    id: string,
    body: PayoutAccountBody,
  ): Promise<ApplicationView> {
    const application = await this.editable(actor, id);
    const data = {
      method: body.method,
      accountTitle: body.accountTitle,
      accountNumberCiphertext: this.crypto.encrypt(body.accountNumber),
      accountLast4: body.accountNumber.slice(-4),
      bankName: body.bankName ?? null,
      verifiedAt: null,
    };
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.payoutAccount.findFirst({
        where: { teacherId: application.teacherId, isDefault: true },
      });
      if (current) {
        await tx.payoutAccount.update({ where: { id: current.id }, data });
      } else {
        await tx.payoutAccount.create({
          data: { ...data, teacherId: application.teacherId, isDefault: true },
        });
      }
    });
    return this.view(application.id);
  }

  async submit(actor: Actor, id: string, client: ClientMeta): Promise<ApplicationView> {
    const application = await this.own(actor, id);
    planApplicationTransition(application.status, 'submit');
    const user = await this.identity.findUser(actor.userId);
    const missing = missingForSubmission({
      displayName: application.displayName,
      dateOfBirth: application.dateOfBirth,
      city: application.city,
      country: application.country,
      hasCnic: application.cnicCiphertext !== null,
      specializations: application.specializations,
      languages: application.languages,
      ageGroups: application.ageGroups,
      bio: application.bio,
      expectedHourlyFeeMinor: application.expectedHourlyFeeMinor,
      expectedMonthlyFeeMinor: application.expectedMonthlyFeeMinor,
      referenceCount: Array.isArray(application.references) ? application.references.length : 0,
      documentTypes: new Set(application.teacher.documents.map((document) => document.type)),
      qualificationCount: application.teacher.qualifications.length,
      hasPayoutAccount: application.teacher.payoutAccounts.length > 0,
      phoneVerified: Boolean(user?.phoneVerifiedAt),
    });
    if (missing.length > 0) {
      throw new InvalidInputError('application-incomplete', 'Complete every required part first.', {
        missing,
      });
    }
    if (
      application.cnicIndex &&
      (await this.applications.cnicUsedElsewhere(application.cnicIndex, application.teacherId))
    ) {
      this.logger.warn({ applicationId: id }, 'CNIC already used on another application');
      await this.security.record({
        type: SecurityEventType.CnicDuplicate,
        userId: actor.userId,
        ipAddress: client.ipAddress,
        metadata: { applicationId: id },
      });
      throw new ConflictError('cnic-in-use', 'This CNIC is already registered. Contact support.');
    }

    const [agreementVersion, conductVersion] = await Promise.all([
      this.settings.get('legal.teacherAgreementVersion'),
      this.settings.get('legal.codeOfConductVersion'),
    ]);
    await this.prisma.$transaction(async (tx) => {
      await this.mustUpdate(
        application.id,
        application.status,
        {
          status: 'SUBMITTED',
          submittedAt: new Date(),
          agreementVersion,
          phone: user?.phone ?? null,
        },
        tx,
      );
      const consent = { subjectUserId: actor.userId, grantedById: actor.userId, ...client };
      await this.identity.recordConsents(
        [
          { ...consent, type: 'TEACHER_AGREEMENT', version: agreementVersion },
          { ...consent, type: 'CODE_OF_CONDUCT', version: conductVersion },
        ],
        tx,
      );
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'teacher_application.submitted',
          entityType: 'teacher_application',
          entityId: application.id,
        },
        tx,
      );
      await this.events.publish(tx, 'teacher_application.submitted', {
        applicationId: application.id,
        teacherId: application.teacherId,
        userId: actor.userId,
      });
    });
    return this.view(application.id);
  }

  private async own(actor: Actor, id: string): Promise<FullApplication> {
    const application = await this.applications.findFull(id);
    if (!application || application.userId !== actor.userId) {
      throw new NotFoundError('application-not-found', 'The application does not exist.');
    }
    return application;
  }

  private async editable(actor: Actor, id: string): Promise<FullApplication> {
    const application = await this.own(actor, id);
    if (!EDITABLE_STATUSES.includes(application.status)) {
      throw new InvalidStateError(
        'application-not-editable',
        'The application cannot be changed now.',
        {
          status: application.status,
        },
      );
    }
    return application;
  }

  private async mustUpdate(
    id: string,
    status: FullApplication['status'],
    data: Prisma.TeacherApplicationUncheckedUpdateManyInput,
    tx: Tx,
  ): Promise<void> {
    if (!(await this.applications.updateIfStatus(id, [status], data, tx))) {
      throw new ConflictError(
        'application-changed',
        'The application changed meanwhile. Reload and try again.',
      );
    }
  }

  private async view(id: string): Promise<ApplicationView> {
    const application = await this.applications.findFull(id);
    if (!application) {
      throw new NotFoundError('application-not-found', 'The application does not exist.');
    }
    return toApplicationView(application);
  }
}
