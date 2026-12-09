import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityEventType } from '../../../infrastructure/security/security-events.js';
import { CHECKSUM_MISMATCH, FileScanJob } from './file-scan.job.js';

/**
 * The presigned PUT stays valid after `complete`, so the scanner must check
 * it scans the bytes that were checked then (same SHA-256). clamd is faked:
 * it reads the whole stream and says clean.
 */

vi.mock('../infrastructure/clamd-client.js', () => ({
  ClamdError: class extends Error {},
  ping: vi.fn(),
  scanStream: vi.fn(async (_options: unknown, source: AsyncIterable<Buffer>) => {
    for await (const _ of source) {
      // drain, as clamd INSTREAM does before answering
    }
    return { status: 'clean' };
  }),
}));

const ORIGINAL = Buffer.from('%PDF-1.7 the proof that was checked');
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function setup(storedBytes: Buffer) {
  const job = Object.create(FileScanJob.prototype) as FileScanJob;
  const updates: { data: { status: string; scanResult?: string } }[] = [];
  const securityEvents: { type: string; metadata?: unknown }[] = [];
  const tx = {
    fileObject: {
      updateMany: vi.fn(async (args: (typeof updates)[number]) => {
        updates.push(args);
        return { count: 1 };
      }),
    },
  };
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([
      {
        id: 'f1',
        key: 'payment-proof/2026/12/x',
        purpose: 'PAYMENT_PROOF',
        original_name: 'proof.pdf',
        uploaded_by_id: 'u1',
        scan_attempts: 1,
        checksum_sha256: sha256(ORIGINAL),
      },
    ]),
    fileObject: tx.fileObject,
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  const storage = {
    openStream: vi.fn(async () => Readable.from([storedBytes])),
    delete: vi.fn().mockResolvedValue(undefined),
  };
  const security = {
    recordIn: vi.fn(async (_tx: unknown, event: (typeof securityEvents)[number]) => {
      securityEvents.push(event);
    }),
  };
  const events = { publish: vi.fn() };
  Object.assign(job, {
    prisma,
    storage,
    security,
    events,
    clamd: {},
    logger: { warn: vi.fn(), error: vi.fn() },
  });
  return { job, updates, securityEvents, storage };
}

describe('FileScanJob checksum check', () => {
  beforeEach(() => vi.clearAllMocks());

  it('marks the file clean when the scanned bytes are the completed upload', async () => {
    const { job, updates, storage } = setup(ORIGINAL);
    await job.scanBatch();
    expect(updates).toEqual([
      expect.objectContaining({ data: expect.objectContaining({ status: 'CLEAN' }) }),
    ]);
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('quarantines a file whose bytes changed after completion', async () => {
    const { job, updates, securityEvents, storage } = setup(Buffer.from('<html>swapped</html>'));
    await job.scanBatch();
    expect(updates).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ status: 'INFECTED', scanResult: CHECKSUM_MISMATCH }),
      }),
    ]);
    expect(securityEvents).toEqual([
      expect.objectContaining({
        type: SecurityEventType.FileInfected,
        metadata: expect.objectContaining({ fileId: 'f1', signature: CHECKSUM_MISMATCH }),
      }),
    ]);
    expect(storage.delete).toHaveBeenCalledWith('payment-proof/2026/12/x');
  });
});
