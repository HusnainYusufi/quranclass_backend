import { createHash } from 'node:crypto';

/** Files scanned per job run. Scans stream whole files, so keep batches small. */
export const SCAN_BATCH_SIZE = 4;

/** How long a presigned upload URL stays valid. S3 checks it when the PUT starts. */
export const UPLOAD_URL_TTL_SECONDS = 2 * 60;

/**
 * A file is scanned only once nobody can still write to its key: its upload
 * URL has expired, plus time for a PUT that started just before expiry to
 * finish. Otherwise a client could swap the bytes after a clean scan.
 */
export const SCAN_AFTER_SECONDS = UPLOAD_URL_TTL_SECONDS + 60;

/** How long a worker holds a file while scanning it. Longer than the clamd timeout. */
export const SCAN_LEASE_SECONDS = 10 * 60;

const BACKOFF_SECONDS = [60, 120, 300, 900, 1_800, 3_600] as const;

/**
 * Wait before retrying a scan that failed (scanner down, timeout). Grows to
 * an hour and stays there: a file is never marked clean because scanning
 * kept failing.
 */
export function scanBackoffSeconds(attempts: number): number {
  const index = Math.min(Math.max(attempts, 1), BACKOFF_SECONDS.length) - 1;
  return BACKOFF_SECONDS[index]!;
}

/** A byte source that hashes what passes through it, so the scanner and the hash see the same bytes. */
export interface HashedSource extends AsyncIterable<Buffer> {
  /** SHA-256 (hex) of every byte read, or null until the source was read to the end. */
  sha256(): string | null;
}

export function hashedSource(source: AsyncIterable<Buffer | Uint8Array | string>): HashedSource {
  const hash = createHash('sha256');
  let digest: string | null = null;
  return {
    async *[Symbol.asyncIterator]() {
      for await (const chunk of source) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        hash.update(buffer);
        yield buffer;
      }
      digest = hash.digest('hex');
    },
    sha256: () => digest,
  };
}

/**
 * Whether the scanned bytes are the bytes checked at upload completion. The
 * presigned PUT can be replayed until it expires, so the object may have
 * been replaced since; an unknown hash on either side counts as a mismatch.
 */
export function sameUpload(storedSha256: string | null, scannedSha256: string | null): boolean {
  return storedSha256 !== null && scannedSha256 !== null && storedSha256 === scannedSha256;
}
