import { randomInt } from 'node:crypto';

/** A 6-digit one-time code from a cryptographic source, zero-padded. */
export function generateOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** The SMS text in the user's language. */
export function otpMessage(code: string, ttlMinutes: number, language: 'en' | 'ur'): string {
  return language === 'ur'
    ? `قرآن کلاس کوڈ: ${code}۔ یہ ${ttlMinutes} منٹ کے لیے درست ہے۔ کسی کو نہ بتائیں۔`
    : `Quran Class code: ${code}. Valid for ${ttlMinutes} minutes. Do not share it.`;
}
