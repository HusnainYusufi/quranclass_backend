import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import {
  type DocumentType,
  type FileObject,
  FilePurpose,
  type Prisma,
  type TeacherChangeRequest,
  type TeacherProfile,
} from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { AuditFacade } from '../../audit/index.js';
import { StorageFacade } from '../../storage/index.js';
import {
  credentialsAfter,
  fileFits,
  fileRoleFor,
  MULTI_PENDING_KINDS,
} from '../domain/change-request.js';
import {
  type AdminChangeRequestListQuery,
  type AdminChangeRequestView,
  type ChangePayload,
  changePayloadSchema,
  type ChangeRequestListQuery,
  type ChangeRequestView,
  type CreateChangeRequestBody,
} from '../lifecycle.contracts.js';

const FILE_URL_TTL_SECONDS = 5 * 60;
/** Ustads who may ask for changes: approved and not deactivated. */
const CAN_REQUEST: ReadonlySet<string> = new Set(['PENDING_AGREEMENT', 'ACTIVE', 'SUSPENDED']);

interface PlannedFile {
  readonly fileId: string;
  readonly documentType: DocumentType;
}

type WithTeacher = TeacherChangeRequest & { teacher: TeacherProfile };

/**
 * Changes to an approved Ustad's verified data (PRD §6, §17): profile
 * details, qualifications, photo, intro video and identity documents. The
 * Ustad asks; staff with teachers.approve approve or reject. Approval applies
 * the change in one transaction and is audited.
 */
@Injectable()
export class ChangeRequestUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  // ── The Ustad ────────────────────────────────────────────────────────────

  async create(actor: Actor, body: CreateChangeRequestBody): Promise<ChangeRequestView> {
    const teacher = await this.ownTeacher(actor);
    if (!CAN_REQUEST.has(teacher.status)) {
      throw new InvalidStateError(
        'teacher-not-approved',
        'Only an approved Ustad can request changes.',
        { status: teacher.status },
      );
    }
    if (!MULTI_PENDING_KINDS.has(body.kind)) {
      const pending = await this.prisma.teacherChangeRequest.findFirst({
        where: { teacherId: teacher.id, kind: body.kind, status: 'PENDING' },
        select: { id: true },
      });
      if (pending) {
        throw pendingConflict();
      }
    }
    const planned = plannedFiles(body);
    const files = await Promise.all(
      planned.map((file) =>
        this.storage.requireAttachable(file.fileId, actor.userId, FilePurpose.TEACHER_DOCUMENT),
      ),
    );
    const role = fileRoleFor(body.kind);
    for (const file of files) {
      if (role && !fileFits(role, file.contentType)) {
        throw new InvalidInputError(
          'document-wrong-format',
          'This file type does not fit the document.',
        );
      }
    }
    if (planned.length > 0) {
      const used = await this.prisma.teacherDocument.count({
        where: { fileId: { in: planned.map((file) => file.fileId) } },
      });
      if (used > 0) {
        throw new InvalidInputError(
          'file-already-attached',
          'This file is already attached to a document. Upload it again.',
        );
      }
    }
    const payload = payloadOf(body);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const request = await tx.teacherChangeRequest.create({
          data: {
            teacherId: teacher.id,
            kind: body.kind,
            payload: payload as Prisma.InputJsonValue,
            fileIds: planned.map((file) => file.fileId),
            note: body.note ?? null,
          },
        });
        await this.record(tx, actor, 'teacher.change_requested', teacher.id, {
          requestId: request.id,
          kind: body.kind,
        });
        await this.events.publish(tx, 'teacher.change_requested', {
          requestId: request.id,
          teacherId: teacher.id,
          userId: teacher.userId,
          kind: body.kind,
        });
        return request;
      });
      return this.view(created, files);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw pendingConflict();
      }
      throw error;
    }
  }

  async listOwn(actor: Actor, query: ChangeRequestListQuery): Promise<Page<ChangeRequestView>> {
    const teacher = await this.ownTeacher(actor);
    const rows = await this.prisma.teacherChangeRequest.findMany({
      where: {
        teacherId: teacher.id,
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const files = await this.filesFor(page.items);
    return {
      items: page.items.map((request) => this.view(request, pick(files, request.fileIds))),
      nextCursor: page.nextCursor,
    };
  }

  async withdraw(actor: Actor, id: string): Promise<ChangeRequestView> {
    const teacher = await this.ownTeacher(actor);
    const request = await this.prisma.teacherChangeRequest.findFirst({
      where: { id, teacherId: teacher.id },
    });
    if (!request) {
      throw changeRequestNotFound();
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const decided = await this.decideIfPending(tx, id, {
        status: 'WITHDRAWN',
        decidedById: actor.userId,
        decisionNote: null,
      });
      await this.record(tx, actor, 'teacher.change_withdrawn', teacher.id, { requestId: id });
      return decided;
    });
    return this.view(updated, await this.filesOf(updated.fileIds));
  }

  // ── Staff ────────────────────────────────────────────────────────────────

  async list(query: AdminChangeRequestListQuery): Promise<Page<AdminChangeRequestView>> {
    const rows = await this.prisma.teacherChangeRequest.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: { teacher: true },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const files = await this.filesFor(page.items);
    return {
      items: page.items.map((request) => this.adminView(request, pick(files, request.fileIds))),
      nextCursor: page.nextCursor,
    };
  }

  async get(id: string): Promise<AdminChangeRequestView> {
    const request = await this.loadWithTeacher(id);
    return this.adminView(request, await this.filesOf(request.fileIds));
  }

  /** Audited, short-lived link to a file of the request (PRD §28). */
  async fileUrl(
    actor: Actor,
    id: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const request = await this.loadWithTeacher(id);
    if (!request.fileIds.includes(fileId)) {
      throw new NotFoundError('file-not-found', 'The file does not exist.');
    }
    const url = await this.storage.downloadUrl(fileId, FILE_URL_TTL_SECONDS);
    await this.record(this.prisma, actor, 'teacher.change_file_viewed', request.teacherId, {
      requestId: id,
      fileId,
    });
    return { url, expiresAt: new Date(Date.now() + FILE_URL_TTL_SECONDS * 1000).toISOString() };
  }

  async approve(
    actor: Actor,
    id: string,
    note: string | undefined,
  ): Promise<AdminChangeRequestView> {
    const request = await this.loadWithTeacher(id);
    if (request.status !== 'PENDING') {
      throw notPending(request);
    }
    const files = await this.filesOf(request.fileIds);
    if (files.some((file) => file.status !== 'CLEAN')) {
      throw new InvalidStateError(
        'file-not-scanned',
        'A file has not passed the malware scan yet.',
      );
    }
    const payload = changePayloadSchema.parse(request.payload);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.decideIfPending(tx, id, {
        status: 'APPROVED',
        decidedById: actor.userId,
        decisionNote: note ?? null,
      });
      await this.apply(tx, actor, request, payload, now);
      await this.record(tx, actor, 'teacher.change_approved', request.teacherId, {
        requestId: id,
        kind: request.kind,
      });
      await this.events.publish(tx, 'teacher.change_decided', {
        requestId: id,
        teacherId: request.teacherId,
        userId: request.teacher.userId,
        kind: request.kind,
        approved: true,
        note: note ?? null,
      });
    });
    return this.get(id);
  }

  async reject(actor: Actor, id: string, reason: string): Promise<AdminChangeRequestView> {
    const request = await this.loadWithTeacher(id);
    await this.prisma.$transaction(async (tx) => {
      await this.decideIfPending(tx, id, {
        status: 'REJECTED',
        decidedById: actor.userId,
        decisionNote: reason,
      });
      await this.record(tx, actor, 'teacher.change_rejected', request.teacherId, {
        requestId: id,
        kind: request.kind,
        reason,
      });
      await this.events.publish(tx, 'teacher.change_decided', {
        requestId: id,
        teacherId: request.teacherId,
        userId: request.teacher.userId,
        kind: request.kind,
        approved: false,
        note: reason,
      });
    });
    return this.get(id);
  }

  // ── Internals ────────────────────────────────────────────────────────────

  /** Writes the approved change to the profile; documents are accepted as reviewed. */
  private async apply(
    tx: Tx,
    actor: Actor,
    request: WithTeacher,
    payload: ChangePayload,
    now: Date,
  ): Promise<void> {
    const teacherId = request.teacherId;
    const acceptDocument = (fileId: string, type: DocumentType) =>
      tx.teacherDocument.create({
        data: {
          teacherId,
          type,
          fileId,
          status: 'ACCEPTED',
          reviewNote: 'Approved change request',
          reviewedById: actor.userId,
          reviewedAt: now,
        },
      });
    const fileId = request.fileIds[0];
    switch (request.kind) {
      case 'PROFILE_DETAILS': {
        const details = payload.details ?? {};
        await tx.teacherProfile.update({ where: { id: teacherId }, data: details });
        return;
      }
      case 'QUALIFICATION': {
        const qualification = payload.qualification;
        if (!qualification) {
          throw invalidPayload();
        }
        const document = fileId ? await acceptDocument(fileId, 'CERTIFICATE') : null;
        await tx.qualification.create({
          data: {
            teacherId,
            type: qualification.type,
            title: qualification.title,
            institution: qualification.institution ?? null,
            year: qualification.year ?? null,
            documentId: document?.id ?? null,
            verifiedAt: now,
            verifiedById: actor.userId,
          },
        });
        await tx.teacherProfile.update({
          where: { id: teacherId },
          data: { credentials: credentialsAfter(request.teacher.credentials, qualification.type) },
        });
        return;
      }
      case 'PHOTO':
      case 'INTRO_VIDEO': {
        if (!fileId) {
          throw invalidPayload();
        }
        await acceptDocument(fileId, request.kind);
        await tx.teacherProfile.update({
          where: { id: teacherId },
          data: request.kind === 'PHOTO' ? { photoFileId: fileId } : { introVideoFileId: fileId },
        });
        return;
      }
      case 'IDENTITY_DOCUMENTS': {
        for (const document of payload.documents ?? []) {
          await acceptDocument(document.fileId, document.type);
        }
        return;
      }
    }
  }

  private async decideIfPending(
    tx: Tx,
    id: string,
    data: {
      status: 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
      decidedById: string;
      decisionNote: string | null;
    },
  ): Promise<TeacherChangeRequest> {
    const [updated] = await tx.teacherChangeRequest.updateManyAndReturn({
      where: { id, status: 'PENDING' },
      data: { ...data, decidedAt: new Date() },
    });
    if (!updated) {
      throw new ConflictError(
        'change-request-not-pending',
        'This request has already been decided or withdrawn.',
      );
    }
    return updated;
  }

  private async ownTeacher(actor: Actor): Promise<TeacherProfile> {
    const teacher = await this.prisma.teacherProfile.findUnique({
      where: { userId: actor.userId },
    });
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    return teacher;
  }

  private async loadWithTeacher(id: string): Promise<WithTeacher> {
    const request = await this.prisma.teacherChangeRequest.findUnique({
      where: { id },
      include: { teacher: true },
    });
    if (!request) {
      throw changeRequestNotFound();
    }
    return request;
  }

  private async filesFor(
    requests: readonly TeacherChangeRequest[],
  ): Promise<ReadonlyMap<string, FileObject>> {
    const files = await this.storage.findFiles(requests.flatMap((request) => request.fileIds));
    return new Map(files.map((file) => [file.id, file]));
  }

  private async filesOf(fileIds: readonly string[]): Promise<FileObject[]> {
    if (fileIds.length === 0) {
      return [];
    }
    const files = await this.storage.findFiles(fileIds);
    return pick(new Map(files.map((file) => [file.id, file])), fileIds);
  }

  private view(request: TeacherChangeRequest, files: readonly FileObject[]): ChangeRequestView {
    return {
      id: request.id,
      teacherId: request.teacherId,
      kind: request.kind,
      payload: changePayloadSchema.parse(request.payload),
      files: files.map((file) => ({
        id: file.id,
        status: file.status,
        contentType: file.contentType,
        originalName: file.originalName,
        sizeBytes: file.sizeBytes,
      })),
      note: request.note,
      status: request.status,
      decisionNote: request.decisionNote,
      decidedAt: request.decidedAt?.toISOString() ?? null,
      createdAt: request.createdAt.toISOString(),
    };
  }

  private adminView(request: WithTeacher, files: readonly FileObject[]): AdminChangeRequestView {
    const teacher = request.teacher;
    return {
      ...this.view(request, files),
      decidedById: request.decidedById,
      teacher: {
        displayName: teacher.displayName,
        status: teacher.status,
        gender: teacher.gender,
        languages: teacher.languages,
        specializations: teacher.specializations,
        ageGroups: teacher.ageGroups,
        yearsExperience: teacher.yearsExperience,
        hasPhoto: teacher.photoFileId !== null,
        hasIntroVideo: teacher.introVideoFileId !== null,
      },
    };
  }

  private record(
    tx: Tx,
    actor: Actor,
    action: string,
    teacherId: string,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'teacher', entityId: teacherId, metadata },
      tx,
    );
  }
}

function plannedFiles(body: CreateChangeRequestBody): PlannedFile[] {
  switch (body.kind) {
    case 'PROFILE_DETAILS':
      return [];
    case 'QUALIFICATION':
      return body.fileId ? [{ fileId: body.fileId, documentType: 'CERTIFICATE' }] : [];
    case 'PHOTO':
      return [{ fileId: body.fileId, documentType: 'PHOTO' }];
    case 'INTRO_VIDEO':
      return [{ fileId: body.fileId, documentType: 'INTRO_VIDEO' }];
    case 'IDENTITY_DOCUMENTS':
      return body.documents.map((document) => ({
        fileId: document.fileId,
        documentType: document.type,
      }));
  }
}

function payloadOf(body: CreateChangeRequestBody): ChangePayload {
  switch (body.kind) {
    case 'PROFILE_DETAILS':
      return { details: body.details };
    case 'QUALIFICATION':
      return { qualification: body.qualification };
    case 'IDENTITY_DOCUMENTS':
      return { documents: body.documents };
    case 'PHOTO':
    case 'INTRO_VIDEO':
      return {};
  }
}

function pick<T>(map: ReadonlyMap<string, T>, ids: readonly string[]): T[] {
  return ids.map((id) => map.get(id)).filter((value): value is T => value !== undefined);
}

function changeRequestNotFound(): NotFoundError {
  return new NotFoundError('change-request-not-found', 'The change request does not exist.');
}

function pendingConflict(): ConflictError {
  return new ConflictError(
    'change-request-pending',
    'A request of this kind is already waiting for review. Withdraw it first.',
  );
}

function notPending(request: { status: string }): ConflictError {
  return new ConflictError(
    'change-request-not-pending',
    'This request has already been decided or withdrawn.',
    { status: request.status },
  );
}

function invalidPayload(): InvalidStateError {
  return new InvalidStateError('change-request-invalid', 'This request cannot be applied.');
}
