import { describe, expect, it } from 'vitest';
import { PortalLinks } from './links.js';

describe('PortalLinks', () => {
  it('builds absolute portal paths without a language prefix', () => {
    const id = '01a24c22-ee84-778d-8b80-53aa11e55dc5';
    for (const build of Object.values(PortalLinks)) {
      const path = build(id);
      // /contact: for people who cannot sign in (a suspended or closed account).
      expect(path).toMatch(/^\/(app|admin|classroom|contact)(\/|$)/);
      expect(path).not.toMatch(/^\/(en|ur)\//);
      expect(path).not.toContain('undefined');
    }
  });

  it('points class notices at the classroom', () => {
    expect(PortalLinks.classroom('abc')).toBe('/classroom/abc');
  });
});
