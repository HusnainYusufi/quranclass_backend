import { describe, expect, it } from 'vitest';
import { type CommissionRuleTerms, resolveCommission, splitEarning } from './commission.js';

const target = { teacherId: 't1', packageId: 'p1', rank: 'ADVANCED' as const };
const at = (iso: string) => new Date(iso);
const rule = (overrides: Partial<CommissionRuleTerms>): CommissionRuleTerms => ({
  id: 'r',
  scope: 'PACKAGE',
  teacherId: null,
  packageId: 'p1',
  rank: null,
  basisPoints: 1800,
  active: true,
  createdAt: at('2026-12-01T00:00:00Z'),
  ...overrides,
});

describe('resolveCommission (ARCHITECTURE §5.6)', () => {
  it('falls back to the global default', () => {
    expect(resolveCommission([], target, 2000)).toEqual({
      basisPoints: 2000,
      source: 'DEFAULT',
      ruleId: null,
    });
  });

  it('prefers teacher+package over teacher over rank over package', () => {
    const rules = [
      rule({ id: 'pkg', scope: 'PACKAGE', basisPoints: 1900 }),
      rule({ id: 'rank', scope: 'RANK', packageId: null, rank: 'ADVANCED', basisPoints: 1700 }),
      rule({
        id: 'teacher',
        scope: 'TEACHER',
        packageId: null,
        teacherId: 't1',
        basisPoints: 1500,
      }),
      rule({ id: 'both', scope: 'TEACHER_PACKAGE', teacherId: 't1', basisPoints: 1000 }),
    ];
    expect(resolveCommission(rules, target, 2000).ruleId).toBe('both');
    expect(resolveCommission(rules.slice(0, 3), target, 2000).ruleId).toBe('teacher');
    expect(resolveCommission(rules.slice(0, 2), target, 2000).ruleId).toBe('rank');
    expect(resolveCommission(rules.slice(0, 1), target, 2000).ruleId).toBe('pkg');
  });

  it('ignores inactive and non-matching rules, and picks the newest of equal scope', () => {
    const rules = [
      rule({ id: 'off', scope: 'TEACHER', packageId: null, teacherId: 't1', active: false }),
      rule({ id: 'other', scope: 'TEACHER', packageId: null, teacherId: 't2' }),
      rule({ id: 'old', basisPoints: 1200 }),
      rule({ id: 'new', basisPoints: 1100, createdAt: at('2026-12-05T00:00:00Z') }),
    ];
    expect(resolveCommission(rules, target, 2000)).toEqual({
      basisPoints: 1100,
      source: 'PACKAGE',
      ruleId: 'new',
    });
  });

  it('never matches a rank rule for an unranked teacher', () => {
    const rules = [rule({ scope: 'RANK', packageId: null, rank: 'ADVANCED' })];
    expect(resolveCommission(rules, { ...target, rank: null }, 2000).source).toBe('DEFAULT');
  });
});

describe('splitEarning', () => {
  it('keeps gross = commission + net', () => {
    expect(splitEarning(30_000, 2000)).toEqual({
      grossMinor: 30_000,
      commissionMinor: 6000,
      netMinor: 24_000,
    });
    const odd = splitEarning(33_333, 1750);
    expect(odd.commissionMinor + odd.netMinor).toBe(33_333);
  });
});
