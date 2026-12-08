import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../common/errors/domain-error.js';
import type { Env } from '../../config/env.js';
import { FilePurpose, FileStatus, type FileObject } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { UPLOAD_URL_TTL_SECONDS } from './domain/scan-policy.js';
import { type AllowedContentType, checkUpload, matchesSignature } from './domain/upload-policy.js';
import { ObjectStorage } from './infrastructure/object-storage.js';
import type { CreateUploadBody, FileResponse, UploadTicket } from './storage.contracts.js';

/**
 * Short on purpose: the URL can be replayed until it expires, even after
 * `complete`. S3 checks expiry when the PUT starts, so a slow upload that
 * starts in time still finishes. The scan job rejects bytes that changed.
 */

/** Filters for listing the files of one purpose. */
export interface FileListQuery {
  readonly cursor?: string | undefined;
  readonly limit: number;
  /** Case-insensitive match on the original file name. */
  readonly q?: string | undefined;
  /** For example `image/` or `application/pdf`. */
  readonly contentTypePrefix?: string | undefined;
  readonly status?: FileStatus | undefined;
}

/** Presigned links to one stored file. */
export interface SignedFileUrls {
  /** Opens in the browser (inline), for previews and thumbnails. */
  readonly viewUrl: string;
  /** Downloads under the original file name. */
  readonly downloadUrl: string;
  readonly expiresAt: Date;
}

/** Files that may be attached to records: uploaded and not found infected. */
const ATTACHABLE: ReadonlySet<FileStatus> = new Set([FileStatus.PENDING_SCAN, FileStatus.CLEAN]);

/** The storage module's public API: private files behind presigned URLs (PRD §28). */
@Injectable()
export class StorageFacade {
  private readonly logger = new Logger(StorageFacade.name);
  private readonly skipScan: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    config: ConfigService<Env, true>,
  ) {
    this.skipScan = config.get('FILE_SCAN_MODE', { infer: true }) === 'skip';
  }

  /** Whether object storage answers (admin integrations page). */
  pingStorage(): Promise<boolean> {
    return this.storage.ping();
  }

  async createUpload(ownerId: string, body: CreateUploadBody): Promise<UploadTicket> {
    const refusal = checkUpload(body.purpose, body.contentType, body.sizeBytes);
    if (refusal) {
      throw new InvalidInputError('upload-not-allowed', refusal);
    }
    const now = new Date();
    const key = [
      body.purpose.toLowerCase().replace(/_/g, '-'),
      now.getUTCFullYear(),
      String(now.getUTCMonth() + 1).padStart(2, '0'),
      randomUUID(),
    ].join('/');
    const file = await this.prisma.fileObject.create({
      data: {
        bucket: this.storage.bucket,
        key,
        purpose: body.purpose,
        contentType: body.contentType,
        sizeBytes: body.sizeBytes,
        originalName: body.fileName ?? null,
        uploadedById: ownerId,
      },
    });
    const uploadUrl = await this.storage.presignPut(
      key,
      body.contentType,
      body.sizeBytes,
      UPLOAD_URL_TTL_SECONDS,
    );
    return {
      fileId: file.id,
      method: 'PUT',
      uploadUrl,
      headers: { 'content-type': body.contentType },
      expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /**
   * Called after the browser's PUT. Checks the stored bytes against what was
   * declared: size, file signature, and records the SHA-256. A mismatch
   * deletes the object.
   */
  async completeUpload(ownerId: string, fileId: string): Promise<FileResponse> {
    const file = await this.ownedFile(fileId, ownerId);
    if (file.status !== FileStatus.PENDING_UPLOAD) {
      return toFileResponse(file);
    }
    const stored = await this.storage.head(file.key);
    if (!stored) {
      throw new InvalidStateError('upload-missing', 'The file has not been uploaded yet.');
    }
    const digest = await this.storage.digest(file.key);
    const mismatch =
      digest.sizeBytes !== file.sizeBytes
        ? 'The uploaded size does not match.'
        : !matchesSignature(file.contentType as AllowedContentType, digest.head)
          ? 'The file content does not match its type.'
          : null;
    if (mismatch) {
      await this.storage.delete(file.key);
      await this.prisma.fileObject.update({
        where: { id: file.id },
        data: { status: FileStatus.DELETED },
      });
      throw new InvalidInputError('upload-mismatch', mismatch);
    }
    const now = new Date();
    const updated = await this.prisma.fileObject.update({
      where: { id: file.id },
      data: {
        status: this.skipScan ? FileStatus.CLEAN : FileStatus.PENDING_SCAN,
        checksumSha256: digest.sha256,
        uploadedAt: now,
        ...(this.skipScan ? { scannedAt: now } : {}),
      },
    });
    return toFileResponse(updated);
  }

  /** A file the user uploaded for this purpose that may be attached to a record. */
  async requireAttachable(
    fileId: string,
    ownerId: string,
    purpose: FilePurpose,
  ): Promise<FileObject> {
    const file = await this.ownedFile(fileId, ownerId);
    if (file.purpose !== purpose) {
      throw new InvalidInputError(
        'file-wrong-purpose',
        'This file was uploaded for something else.',
      );
    }
    if (!ATTACHABLE.has(file.status)) {
      throw new InvalidStateError('file-not-ready', 'Finish uploading the file first.', {
        status: file.status,
      });
    }
    return file;
  }

  async findFiles(fileIds: readonly string[]): Promise<FileObject[]> {
    return this.prisma.fileObject.findMany({ where: { id: { in: [...fileIds] } } });
  }

  /**
   * Uploaded files of one purpose, newest first, as `limit + 1` rows for
   * keyset paging. Unfinished uploads and deleted files are left out.
   */
  async listByPurpose(purpose: FilePurpose, query: FileListQuery): Promise<FileObject[]> {
    return this.prisma.fileObject.findMany({
      where: {
        purpose,
        status: query.status ?? { notIn: [FileStatus.PENDING_UPLOAD, FileStatus.DELETED] },
        ...(query.q ? { originalName: { contains: query.q, mode: 'insensitive' as const } } : {}),
        ...(query.contentTypePrefix
          ? { contentType: { startsWith: query.contentTypePrefix } }
          : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
  }

  /** Short-lived view and download links for a file already loaded; null unless CLEAN. */
  async signedUrls(file: FileObject, ttlSeconds: number): Promise<SignedFileUrls | null> {
    if (file.status !== FileStatus.CLEAN) {
      return null;
    }
    const [viewUrl, downloadUrl] = await Promise.all([
      this.storage.presignGet(file.key, ttlSeconds),
      this.storage.presignGet(file.key, ttlSeconds, file.originalName ?? file.id),
    ]);
    return { viewUrl, downloadUrl, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
  }

  /** Short-lived download link. Only CLEAN files are served. */
  async downloadUrl(fileId: string, ttlSeconds: number, asAttachment = false): Promise<string> {
    const file = await this.prisma.fileObject.findUnique({ where: { id: fileId } });
    if (!file || file.status === FileStatus.DELETED) {
      throw new NotFoundError('file-not-found', 'The file does not exist.');
    }
    if (file.status !== FileStatus.CLEAN) {
      throw new InvalidStateError('file-not-scanned', 'The file is still being checked.', {
        status: file.status,
      });
    }
    return this.storage.presignGet(
      file.key,
      ttlSeconds,
      asAttachment ? (file.originalName ?? file.id) : undefined,
    );
  }

  /**
   * Retention: deletes the stored bytes and marks the file DELETED. Returns
   * false if it was already deleted. Records that point at the file keep the
   * reference; downloads then answer "file-not-found".
   */
  async purge(fileId: string): Promise<boolean> {
    const file = await this.prisma.fileObject.findUnique({ where: { id: fileId } });
    if (!file || file.status === FileStatus.DELETED) {
      return false;
    }
    await this.storage.delete(file.key);
    await this.prisma.fileObject.update({
      where: { id: file.id },
      data: { status: FileStatus.DELETED },
    });
    return true;
  }

  private async ownedFile(fileId: string, ownerId: string): Promise<FileObject> {
    const file = await this.prisma.fileObject.findUnique({ where: { id: fileId } });
    if (!file || file.status === FileStatus.DELETED) {
      throw new NotFoundError('file-not-found', 'The file does not exist.');
    }
    if (file.uploadedById !== ownerId) {
      this.logger.warn({ fileId, ownerId }, 'File access by a non-owner refused');
      throw new ForbiddenError('file-not-owned', 'This file belongs to someone else.');
    }
    return file;
  }
}

export function toFileResponse(file: FileObject): FileResponse {
  return {
    id: file.id,
    purpose: file.purpose,
    status: file.status,
    contentType: file.contentType,
    sizeBytes: file.sizeBytes,
    originalName: file.originalName,
    createdAt: file.createdAt.toISOString(),
  };
}
