import { describe, expect, it } from 'vitest';
import { normalizeVerificationCode } from './verification-code.js';

describe('normalizeVerificationCode', () => {
  it('trims, upper-cases and drops grouping', () => {
    expect(normalizeVerificationCode('  abcde23456 ')).toBe('ABCDE23456');
    expect(normalizeVerificationCode('ABCDE-23456')).toBe('ABCDE23456');
    expect(normalizeVerificationCode('abc de 234 56')).toBe('ABCDE23456');
  });

  it('rejects codes outside base32 or of the wrong length', () => {
    expect(normalizeVerificationCode('ABCDE1')).toBeNull();
    expect(normalizeVerificationCode('ABCDE23450')).toBeNull();
    expect(normalizeVerificationCode('ABCDE234567')).toBeNull();
  });
});
