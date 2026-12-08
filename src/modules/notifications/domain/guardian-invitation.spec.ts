import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './templates.js';

/**
 * The guardian invitation goes to whatever address or phone the learner
 * typed (PUT /me/guardian). It must not echo the guardian name they typed, so
 * the form cannot send chosen words to a stranger.
 */
describe('guardian invitation templates', () => {
  const keys = [
    'student.guardian_consent_request',
    'student.guardian_consent_request.sms',
  ] as const;

  it.each(keys)('%s uses no guardian name', (key) => {
    for (const locale of ['en', 'ur'] as const) {
      const { title, body } = TEMPLATES[key][locale];
      expect(`${title} ${body}`).not.toContain('{guardianName}');
      expect(body).toContain('{learnerName}');
    }
  });
});
