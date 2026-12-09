import pino from 'pino';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { redactSecretPaths, serializeRequest } from './redact-url.js';

const TOKEN = 'Abc123.secret-signature_x';

describe('redactSecretPaths', () => {
  it('hides the guardian-consent link token, with or without a suffix or query', () => {
    expect(redactSecretPaths(`/api/v1/guardian-consents/${TOKEN}`)).toBe(
      '/api/v1/guardian-consents/[Redacted]',
    );
    expect(redactSecretPaths(`/api/v1/guardian-consents/${TOKEN}/confirm?x=1`)).toBe(
      '/api/v1/guardian-consents/[Redacted]/confirm?x=1',
    );
  });

  it('leaves other URLs alone', () => {
    expect(redactSecretPaths('/api/v1/me/guardian-requests/abc')).toBe(
      '/api/v1/me/guardian-requests/abc',
    );
  });
});

describe('serializeRequest', () => {
  it('keeps the token out of a logged request line', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logger = pino({ serializers: { req: serializeRequest } }, sink);
    logger.info({ req: { method: 'POST', url: `/api/v1/guardian-consents/${TOKEN}/decline` } });
    expect(lines.join('')).not.toContain(TOKEN);
    expect(lines.join('')).toContain('/api/v1/guardian-consents/[Redacted]/decline');
  });
});
