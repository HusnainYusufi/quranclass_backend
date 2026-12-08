import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isValidTwilioSignature, twilioSignature } from './twilio-signature.js';

const TOKEN = '12345';
const URL = 'https://mycompany.com/myapp.php?foo=1&bar=2';
const PARAMS = {
  CallSid: 'CA1234567890ABCDE',
  Caller: '+12349013030',
  Digits: '1234',
  From: '+12349013030',
  To: '+18005551212',
};

describe('twilioSignature', () => {
  it('matches the example in the Twilio security documentation', () => {
    // Twilio's published example: same token, URL and parameters.
    expect(twilioSignature(TOKEN, URL, PARAMS)).toBe('0/KCTR6DLpKmkAf8muzZqo1nDgQ=');
  });

  it('sorts keys and repeated values before signing', () => {
    const manual = createHmac('sha1', TOKEN)
      .update('https://x.test/cbA1A2B0', 'utf8')
      .digest('base64');
    expect(twilioSignature(TOKEN, 'https://x.test/cb', { B: '0', A: ['2', '1'] })).toBe(manual);
  });

  it('validates in constant time and rejects tampering', () => {
    const signature = twilioSignature(TOKEN, URL, PARAMS);
    expect(isValidTwilioSignature(TOKEN, URL, PARAMS, signature)).toBe(true);
    expect(isValidTwilioSignature(TOKEN, URL, { ...PARAMS, Digits: '9999' }, signature)).toBe(
      false,
    );
    expect(isValidTwilioSignature(TOKEN, URL, PARAMS, undefined)).toBe(false);
    expect(isValidTwilioSignature(TOKEN, URL, PARAMS, 'short')).toBe(false);
  });
});
