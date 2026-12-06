import { describe, expect, it } from 'vitest';
import { channelsFor, dedupeKey, portalUrl, retryDelaySeconds } from './delivery-policy.js';

describe('delivery policy', () => {
  it('backs off exponentially with a cap', () => {
    expect(retryDelaySeconds(1)).toBe(30);
    expect(retryDelaySeconds(2)).toBe(60);
    expect(retryDelaySeconds(4)).toBe(240);
    expect(retryDelaySeconds(20)).toBe(3_600);
  });

  it('keeps in-app notifications even when the user turns everything off', () => {
    const disabled = new Set(['IN_APP', 'EMAIL', 'SMS'] as const);
    expect(channelsFor(['IN_APP', 'EMAIL', 'SMS'], disabled)).toEqual(['IN_APP']);
    expect(channelsFor(['IN_APP', 'EMAIL'], new Set())).toEqual(['IN_APP', 'EMAIL']);
  });

  it('builds dedupe keys and localized portal links', () => {
    expect(dedupeKey('evt:tpl', 'u1', 'EMAIL')).toBe('evt:tpl:u1:EMAIL');
    expect(portalUrl('http://localhost:3300/', 'ur', '/app/classes/1')).toBe(
      'http://localhost:3300/ur/app/classes/1',
    );
    expect(portalUrl('http://localhost:3300', 'en', null)).toBe('http://localhost:3300/en');
  });
});
