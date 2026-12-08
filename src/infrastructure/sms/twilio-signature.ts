import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Twilio request signature (X-Twilio-Signature) for a form-encoded POST:
 * base64(HMAC-SHA1(authToken, url + each param key+value, sorted by key)).
 * https://www.twilio.com/docs/usage/security#validating-requests
 */
export function twilioSignature(
  authToken: string,
  url: string,
  params: Readonly<Record<string, unknown>>,
): string {
  let data = url;
  for (const key of Object.keys(params).sort()) {
    const raw = params[key];
    const values = (Array.isArray(raw) ? raw : [raw]).map((value) =>
      typeof value === 'string'
        ? value
        : value === undefined || value === null
          ? ''
          : String(value),
    );
    for (const value of values.sort()) {
      data += key + value;
    }
  }
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

/** Constant-time check of a presented X-Twilio-Signature header. */
export function isValidTwilioSignature(
  authToken: string,
  url: string,
  params: Readonly<Record<string, unknown>>,
  presented: string | undefined,
): boolean {
  if (!presented) {
    return false;
  }
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const actual = Buffer.from(presented);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
