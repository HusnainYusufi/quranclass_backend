import { describe, expect, it } from 'vitest';
import { SECURITY_EVENT_TYPES } from '../../../infrastructure/security/security-events.js';
import { ALERT_RULE_KEYS, ALERT_RULES, subjectsToAlert } from './alert-rules.js';

describe('alert rules', () => {
  it('have unique keys and watch known event types', () => {
    expect(new Set(ALERT_RULE_KEYS).size).toBe(ALERT_RULE_KEYS.length);
    for (const rule of ALERT_RULES) {
      expect(SECURITY_EVENT_TYPES).toContain(rule.eventType);
    }
  });

  it('never alert on their own alerts (no feedback loop)', () => {
    expect(ALERT_RULES.map((rule) => rule.eventType)).not.toContain('alert.raised');
  });
});

describe('subjectsToAlert', () => {
  const counts = [
    { subject: 'u1', userId: 'u1', count: 12 },
    { subject: 'u2', userId: 'u2', count: 9 },
    { subject: '203.0.113.9', userId: null, count: 40 },
  ];

  it('returns subjects at or over the threshold', () => {
    expect(subjectsToAlert(counts, 10, new Set()).map((entry) => entry.subject)).toEqual([
      'u1',
      '203.0.113.9',
    ]);
    expect(subjectsToAlert(counts, 9, new Set()).map((entry) => entry.subject)).toContain('u2');
  });

  it('skips subjects already alerted in this window', () => {
    expect(subjectsToAlert(counts, 10, new Set(['u1'])).map((entry) => entry.subject)).toEqual([
      '203.0.113.9',
    ]);
  });
});
