import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashedSource, sameUpload, SCAN_LEASE_SECONDS, scanBackoffSeconds } from './scan-policy.js';

describe('scanBackoffSeconds', () => {
  it('grows with each failed attempt and caps at an hour', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 50].map(scanBackoffSeconds)).toEqual([
      60, 120, 300, 900, 1_800, 3_600, 3_600, 3_600,
    ]);
  });

  it('treats a zero or negative count as the first attempt', () => {
    expect(scanBackoffSeconds(0)).toBe(60);
    expect(scanBackoffSeconds(-3)).toBe(60);
  });

  it('leases a file for longer than the longest clamd timeout we allow by default', () => {
    expect(SCAN_LEASE_SECONDS).toBeGreaterThan(120);
  });
});

describe('hashedSource', () => {
  async function* chunks(...parts: (string | Uint8Array)[]) {
    yield* parts;
  }

  it('passes every byte through and hashes them once read to the end', async () => {
    const source = hashedSource(chunks('%PDF-', new Uint8Array([1, 2, 3])));
    expect(source.sha256()).toBeNull();
    const seen: Buffer[] = [];
    for await (const chunk of source) {
      seen.push(chunk);
    }
    const bytes = Buffer.concat(seen);
    expect(bytes).toEqual(Buffer.concat([Buffer.from('%PDF-'), Buffer.from([1, 2, 3])]));
    expect(source.sha256()).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('has no hash when reading stopped early', async () => {
    const source = hashedSource(chunks('a', 'b'));
    for await (const _ of source) {
      break;
    }
    expect(source.sha256()).toBeNull();
  });
});

describe('sameUpload', () => {
  it('matches only two known, equal hashes', () => {
    expect(sameUpload('abc', 'abc')).toBe(true);
    expect(sameUpload('abc', 'abd')).toBe(false);
    expect(sameUpload(null, 'abc')).toBe(false);
    expect(sameUpload('abc', null)).toBe(false);
  });
});
