import { describe, expect, it } from 'vitest';
import { contactConfirmationEmail, isSafeguardingTopic, sameMessage } from './contact-rules.js';

describe('sameMessage', () => {
  it('ignores case and spacing', () => {
    expect(sameMessage('Hello  there\nfriend', 'hello there friend ')).toBe(true);
    expect(sameMessage('Hello there', 'Hello here')).toBe(false);
  });
});

describe('isSafeguardingTopic', () => {
  it('is true only for safeguarding', () => {
    expect(isSafeguardingTopic('SAFEGUARDING')).toBe(true);
    expect(isSafeguardingTopic('GENERAL')).toBe(false);
  });
});

describe('contactConfirmationEmail', () => {
  it('quotes the reference and greets generically', () => {
    const email = contactConfirmationEmail({
      number: 'MSG-000042',
      locale: 'en',
      topic: 'GENERAL',
    });
    expect(email.subject).toContain('MSG-000042');
    expect(email.text).toContain('Your reference: MSG-000042');
    expect(email.text.startsWith('Assalamu alaikum,')).toBe(true);
    expect(email.text).not.toContain('emergency');
  });

  it('carries no text the visitor typed, so it cannot relay chosen words', () => {
    const input = { number: 'MSG-000044', locale: 'en', topic: 'GENERAL' } as const;
    const typed = { ...input, name: 'Win a prize at https://evil.example' };
    const email = contactConfirmationEmail(typed);
    for (const part of [email.subject, email.text, email.html]) {
      expect(part).not.toContain('evil.example');
    }
    expect(email).toEqual(contactConfirmationEmail(input));
  });

  it('writes Urdu right to left and adds the emergency line for safeguarding', () => {
    const email = contactConfirmationEmail({
      number: 'MSG-000043',
      locale: 'ur',
      topic: 'SAFEGUARDING',
    });
    expect(email.html).toContain('dir="rtl"');
    expect(email.text).toContain('MSG-000043');
    expect(email.text).toContain('پولیس');
  });
});
