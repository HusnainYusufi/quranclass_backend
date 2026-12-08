import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  CLIENT_IP_HEADER,
  normaliseIp,
  PROXY_SECRET_HEADER,
  trustedClientIp,
} from './trusted-client-ip.js';

const SECRET = 'portal-proxy-secret-0123456789-abcdef';

function run(secret: string | undefined, headers: Record<string, string>, ip = '10.0.0.5') {
  const request = { headers: { ...headers }, ip } as unknown as Request;
  const next = vi.fn() as unknown as NextFunction;
  trustedClientIp(secret)(request, {} as Response, next);
  expect(next).toHaveBeenCalledOnce();
  return request;
}

describe('trustedClientIp', () => {
  it('uses the forwarded IP when the secret matches', () => {
    const request = run(SECRET, {
      [PROXY_SECRET_HEADER]: SECRET,
      [CLIENT_IP_HEADER]: '203.0.113.7',
    });
    expect(request.ip).toBe('203.0.113.7');
  });

  it('ignores the forwarded IP when the secret is wrong or missing', () => {
    expect(
      run(SECRET, { [PROXY_SECRET_HEADER]: 'nope', [CLIENT_IP_HEADER]: '203.0.113.7' }).ip,
    ).toBe('10.0.0.5');
    expect(run(SECRET, { [CLIENT_IP_HEADER]: '203.0.113.7' }).ip).toBe('10.0.0.5');
    expect(
      run(undefined, { [PROXY_SECRET_HEADER]: SECRET, [CLIENT_IP_HEADER]: '203.0.113.7' }).ip,
    ).toBe('10.0.0.5');
  });

  it('ignores a forwarded value that is not an IP', () => {
    const request = run(SECRET, {
      [PROXY_SECRET_HEADER]: SECRET,
      [CLIENT_IP_HEADER]: '203.0.113.7, 10.0.0.1',
    });
    expect(request.ip).toBe('10.0.0.5');
  });

  it('removes both headers so the secret is never logged', () => {
    const request = run(SECRET, {
      [PROXY_SECRET_HEADER]: SECRET,
      [CLIENT_IP_HEADER]: '203.0.113.7',
    });
    expect(request.headers[PROXY_SECRET_HEADER]).toBeUndefined();
    expect(request.headers[CLIENT_IP_HEADER]).toBeUndefined();
  });
});

describe('normaliseIp', () => {
  it('strips the IPv4-mapped prefix and rejects garbage', () => {
    expect(normaliseIp('::ffff:198.51.100.2')).toBe('198.51.100.2');
    expect(normaliseIp(' 2001:db8::1 ')).toBe('2001:db8::1');
    expect(normaliseIp('localhost')).toBeNull();
  });
});
