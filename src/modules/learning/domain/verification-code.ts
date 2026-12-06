/** Certificate verification codes: 10 characters of RFC 4648 base32 (A–Z, 2–7). */
export const VERIFICATION_CODE_PATTERN = /^[A-Z2-7]{10}$/;

/**
 * Normalises a code typed or scanned by a person: drops spaces and dashes
 * (codes may be printed in groups) and upper-cases it. Returns null when the
 * result is not a valid code.
 */
export function normalizeVerificationCode(input: string): string | null {
  const code = input.replace(/[\s-]+/g, '').toUpperCase();
  return VERIFICATION_CODE_PATTERN.test(code) ? code : null;
}
