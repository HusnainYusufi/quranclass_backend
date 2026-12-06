import { describe, expect, it } from 'vitest';
import { ageInYears } from './age.js';

describe('ageInYears', () => {
  const dob = new Date('2008-12-06T00:00:00Z');
  it('turns 18 on the birthday, not the day before', () => {
    expect(ageInYears(dob, new Date('2026-12-05T23:00:00Z'))).toBe(17);
    expect(ageInYears(dob, new Date('2026-12-06T00:00:00Z'))).toBe(18);
  });
  it('handles leap-day birthdays', () => {
    expect(ageInYears(new Date('2008-02-29T00:00:00Z'), new Date('2026-02-28T00:00:00Z'))).toBe(17);
    expect(ageInYears(new Date('2008-02-29T00:00:00Z'), new Date('2026-03-01T00:00:00Z'))).toBe(18);
  });
});
