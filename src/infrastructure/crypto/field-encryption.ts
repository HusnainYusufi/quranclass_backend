import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { Env } from '../../config/env.js';

const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Application-level encryption for sensitive fields such as CNIC and account
 * numbers (PRD §28), plus keyed hashes for lookups and one-time codes.
 *
 * Ciphertext format: "<keyVersion>:<base64(iv | tag | ciphertext)>". The first
 * configured key encrypts; every configured key can decrypt, so keys rotate
 * by adding a new first key and re-encrypting in the background.
 */
@Injectable()
export class FieldEncryption {
  private readonly keys: ReadonlyMap<string, Buffer>;
  private readonly currentVersion: string;
  private readonly indexKey: Buffer;

  constructor(config: ConfigService<Env, true>) {
    this.keys = config.get('FIELD_ENCRYPTION_KEYS', { infer: true });
    const [first] = this.keys.keys();
    if (!first) {
      throw new Error('FIELD_ENCRYPTION_KEYS is empty.');
    }
    this.currentVersion = first;
    this.indexKey = Buffer.from(config.get('FIELD_INDEX_KEY', { infer: true }), 'base64');
  }

  encrypt(plaintext: string): string {
    const key = this.keys.get(this.currentVersion);
    if (!key) {
      throw new Error('Current encryption key is missing.');
    }
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const packed = Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    return `${this.currentVersion}:${packed}`;
  }

  /** @throws Error when the key version is unknown or the ciphertext was tampered with. */
  decrypt(ciphertext: string): string {
    const separator = ciphertext.indexOf(':');
    const key = this.keys.get(ciphertext.slice(0, separator));
    if (separator < 1 || !key) {
      throw new Error('Unknown encryption key version.');
    }
    const packed = Buffer.from(ciphertext.slice(separator + 1), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, packed.subarray(0, IV_BYTES));
    decipher.setAuthTag(packed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(packed.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  }

  /**
   * Deterministic keyed hash for equality lookups on encrypted values, for
   * example duplicate CNICs. `purpose` separates indexes from each other.
   */
  blindIndex(purpose: string, value: string): string {
    return createHmac('sha256', this.indexKey).update(`${purpose}\u0000${value}`).digest('hex');
  }

  /** Constant-time comparison of two hex digests from blindIndex(). */
  matches(expectedHex: string, actualHex: string): boolean {
    const expected = Buffer.from(expectedHex, 'hex');
    const actual = Buffer.from(actualHex, 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}
