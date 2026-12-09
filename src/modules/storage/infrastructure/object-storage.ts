import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { UnavailableError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';

const HEAD_BYTES = 16;

export interface StoredObject {
  readonly sizeBytes: number;
  readonly contentType: string | null;
}

/** Thin adapter over the S3 API. Every call has a timeout and maps failures to 503. */
@Injectable()
export class ObjectStorage implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ObjectStorage.name);
  private readonly client: S3Client;
  readonly bucket: string;
  private readonly createBucketOnStart: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.bucket = config.get('S3_BUCKET', { infer: true });
    this.createBucketOnStart = config.get('NODE_ENV', { infer: true }) !== 'production';
    this.client = new S3Client({
      endpoint: config.get('S3_ENDPOINT', { infer: true }),
      region: config.get('S3_REGION', { infer: true }),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
      credentials: {
        accessKeyId: config.get('S3_ACCESS_KEY_ID', { infer: true }),
        secretAccessKey: config.get('S3_SECRET_ACCESS_KEY', { infer: true }),
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      requestHandler: { requestTimeout: 30_000, connectionTimeout: 5_000 },
      maxAttempts: 3,
    });
  }

  /** Development convenience: create the bucket if it is missing. Never in production. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.createBucketOnStart) {
      return;
    }
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.logger.log({ bucket: this.bucket }, 'Created development bucket');
        return;
      }
      this.logger.warn({ err: error }, 'Object storage is not reachable; uploads will fail');
    }
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }

  presignPut(
    key: string,
    contentType: string,
    sizeBytes: number,
    expiresInSeconds: number,
  ): Promise<string> {
    return this.call('presign upload', () =>
      getSignedUrl(
        this.client,
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ContentType: contentType,
          ContentLength: sizeBytes,
        }),
        {
          expiresIn: expiresInSeconds,
          signableHeaders: new Set(['content-type', 'content-length']),
        },
      ),
    );
  }

  presignGet(key: string, expiresInSeconds: number, downloadName?: string): Promise<string> {
    return this.call('presign download', () =>
      getSignedUrl(
        this.client,
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ...(downloadName
            ? {
                ResponseContentDisposition: `attachment; filename="${downloadName.replace(/[^\w.-]/g, '_')}"`,
              }
            : {}),
        }),
        { expiresIn: expiresInSeconds },
      ),
    );
  }

  /** @returns null when the object does not exist. */
  /** Whether the bucket answers, for the admin integrations page. */
  async ping(): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }), {
        abortSignal: AbortSignal.timeout(5_000),
      });
      return true;
    } catch {
      return false;
    }
  }

  async head(key: string): Promise<StoredObject | null> {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return { sizeBytes: result.ContentLength ?? 0, contentType: result.ContentType ?? null };
    } catch (error) {
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) {
        return null;
      }
      throw this.unavailable('head object', error);
    }
  }

  /** Streams the object once: first bytes for type sniffing, SHA-256 of everything. */
  async digest(key: string): Promise<{ head: Buffer; sha256: string; sizeBytes: number }> {
    return this.call('read object', async () => {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      const body = result.Body as Readable | undefined;
      if (!body) {
        throw new Error('Empty object body');
      }
      const hash = createHash('sha256');
      const headChunks: Buffer[] = [];
      let headLength = 0;
      let sizeBytes = 0;
      for await (const chunk of body) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        hash.update(buffer);
        sizeBytes += buffer.length;
        if (headLength < HEAD_BYTES) {
          headChunks.push(buffer.subarray(0, HEAD_BYTES - headLength));
          headLength += Math.min(buffer.length, HEAD_BYTES - headLength);
        }
      }
      return { head: Buffer.concat(headChunks), sha256: hash.digest('hex'), sizeBytes };
    });
  }

  /** The object's bytes as a stream, for the malware scanner. */
  async openStream(key: string): Promise<Readable> {
    return this.call('open object', async () => {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      const body = result.Body as Readable | undefined;
      if (!body) {
        throw new Error('Empty object body');
      }
      return body;
    });
  }

  async delete(key: string): Promise<void> {
    await this.call('delete object', () =>
      this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })),
    );
  }

  private async call<T>(operation: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      throw this.unavailable(operation, error);
    }
  }

  private unavailable(operation: string, error: unknown): UnavailableError {
    this.logger.error({ err: error, operation }, 'Object storage call failed');
    return new UnavailableError(
      'storage-unavailable',
      'File storage is not available. Try again shortly.',
    );
  }
}
