/**
 * Routes that carry a secret in the path. The secret segment is replaced
 * before a URL is logged: a guardian-consent link token lets whoever holds it
 * decline for the guardian, and logs reach more people than the guardian.
 */
const SECRET_PATH_SEGMENTS: readonly RegExp[] = [/(\/guardian-consents\/)[^/?#]+/g];

export const REDACTED = '[Redacted]';

/** The URL with every secret path segment replaced by `[Redacted]`. */
export function redactSecretPaths(url: string): string {
  return SECRET_PATH_SEGMENTS.reduce(
    (current, pattern) => current.replace(pattern, `$1${REDACTED}`),
    url,
  );
}

/**
 * pino-http `req` serializer, run on the standard serialized request: hides
 * secret path segments in the logged URL.
 */
export function serializeRequest<T extends { url?: unknown }>(req: T): T {
  if (typeof req.url === 'string') {
    req.url = redactSecretPaths(req.url);
  }
  return req;
}
