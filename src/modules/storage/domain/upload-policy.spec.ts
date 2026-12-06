import { describe, expect, it } from 'vitest';
import { checkUpload, matchesSignature } from './upload-policy.js';

describe('upload policy', () => {
  it('limits types and sizes per purpose', () => {
    expect(checkUpload('TEACHER_DOCUMENT', 'application/pdf', 1_000)).toBeNull();
    expect(checkUpload('TEACHER_DOCUMENT', 'video/mp4', 50 * 1024 * 1024)).toBeNull();
    expect(checkUpload('AVATAR', 'application/pdf', 1_000)).toMatch(/not accepted/);
    expect(checkUpload('PAYMENT_PROOF', 'image/png', 11 * 1024 * 1024)).toMatch(
      /larger than 10 MB/,
    );
  });

  it('checks file signatures against the declared type', () => {
    expect(
      matchesSignature('image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe(true);
    expect(matchesSignature('image/png', Buffer.from('%PDF-1.4'))).toBe(false);
    expect(matchesSignature('application/pdf', Buffer.from('%PDF-1.7'))).toBe(true);
    expect(matchesSignature('image/webp', Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe(true);
    expect(matchesSignature('video/mp4', Buffer.from('\0\0\0\x18ftypmp42'))).toBe(true);
  });
});
