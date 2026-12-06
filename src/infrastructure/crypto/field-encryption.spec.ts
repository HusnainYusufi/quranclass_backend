import type { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../config/env.js';
import { FieldEncryption } from './field-encryption.js';

function make(keys: [string, Buffer][]): FieldEncryption {
  const values: Partial<Env> = {
    FIELD_ENCRYPTION_KEYS: new Map(keys),
    FIELD_INDEX_KEY: randomBytes(32).toString('base64'),
  };
  return new FieldEncryption({ get: (key: keyof Env) => values[key] } as unknown as ConfigService<
    Env,
    true
  >);
}

describe('FieldEncryption', () => {
  const v1 = randomBytes(32);

  it('round-trips and never repeats ciphertext', () => {
    const crypto = make([['v1', v1]]);
    const a = crypto.encrypt('3520212345671');
    const b = crypto.encrypt('3520212345671');
    expect(a).not.toBe(b);
    expect(a.startsWith('v1:')).toBe(true);
    expect(crypto.decrypt(a)).toBe('3520212345671');
  });

  it('decrypts old versions after rotation', () => {
    const old = make([['v1', v1]]).encrypt('secret');
    const rotated = make([
      ['v2', randomBytes(32)],
      ['v1', v1],
    ]);
    expect(rotated.decrypt(old)).toBe('secret');
    expect(rotated.encrypt('x').startsWith('v2:')).toBe(true);
  });

  it('rejects tampered ciphertext', () => {
    const crypto = make([['v1', v1]]);
    const token = crypto.encrypt('secret');
    const tampered = `${token.slice(0, -4)}AAAA`;
    expect(() => crypto.decrypt(tampered)).toThrow();
  });

  it('builds stable, purpose-separated blind indexes', () => {
    const crypto = make([['v1', v1]]);
    expect(crypto.blindIndex('cnic', '1')).toBe(crypto.blindIndex('cnic', '1'));
    expect(crypto.blindIndex('cnic', '1')).not.toBe(crypto.blindIndex('otp', '1'));
    expect(crypto.matches(crypto.blindIndex('cnic', '1'), crypto.blindIndex('cnic', '1'))).toBe(
      true,
    );
  });
});
