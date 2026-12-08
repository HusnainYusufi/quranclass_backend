import type { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

/** Header carrying the browser's IP, set by the portal server on its API calls. */
export const CLIENT_IP_HEADER = 'x-qc-client-ip';
/** Header carrying PORTAL_PROXY_SECRET, proving the client IP header came from the portal. */
export const PROXY_SECRET_HEADER = 'x-qc-proxy-secret';

/**
 * The portal renders pages on its own server, so every anonymous API call
 * arrives from the portal's IP. Without this, the whole public site would
 * share one rate-limit bucket and audit rows would show the portal's address.
 *
 * When a request carries the shared secret, the forwarded browser IP replaces
 * `request.ip` for everything downstream (rate limits, consents, audit,
 * security events). Without a valid secret the headers are ignored, so a
 * browser cannot spoof its IP. The secret header is removed either way, so it
 * is never logged.
 */
export function trustedClientIp(secret: string | undefined) {
  const expected = secret ? Buffer.from(secret) : null;
  return (request: Request, _response: Response, next: NextFunction): void => {
    const presented = request.headers[PROXY_SECRET_HEADER];
    const forwarded = request.headers[CLIENT_IP_HEADER];
    delete request.headers[PROXY_SECRET_HEADER];
    delete request.headers[CLIENT_IP_HEADER];
    if (expected && typeof presented === 'string' && typeof forwarded === 'string') {
      const ip = normaliseIp(forwarded);
      if (ip && secretMatches(expected, presented)) {
        Object.defineProperty(request, 'ip', { value: ip, configurable: true, enumerable: true });
      }
    }
    next();
  };
}

/** A bare IPv4 or IPv6 address, with an IPv4-mapped prefix removed; null if not an IP. */
export function normaliseIp(value: string): string | null {
  const trimmed = value.trim().replace(/^::ffff:/i, '');
  return isIP(trimmed) ? trimmed : null;
}

function secretMatches(expected: Buffer, presented: string): boolean {
  const actual = Buffer.from(presented);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
