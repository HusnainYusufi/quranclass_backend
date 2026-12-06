import type { CommissionScope, TeacherRank } from '../../../generated/prisma/enums.js';
import { applyBasisPoints, assertMinor } from './money.js';

export interface CommissionRuleTerms {
  readonly id: string;
  readonly scope: CommissionScope;
  readonly teacherId: string | null;
  readonly packageId: string | null;
  readonly rank: TeacherRank | null;
  readonly basisPoints: number;
  readonly active: boolean;
  readonly createdAt: Date;
}

export interface CommissionTarget {
  readonly teacherId: string;
  readonly packageId: string;
  readonly rank: TeacherRank | null;
}

export interface ResolvedCommission {
  readonly basisPoints: number;
  /** The winning rule's scope, or DEFAULT for the global setting. */
  readonly source: CommissionScope | 'DEFAULT';
  readonly ruleId: string | null;
}

/** Most specific first (ARCHITECTURE §5.6). */
const PRECEDENCE: readonly CommissionScope[] = ['TEACHER_PACKAGE', 'TEACHER', 'RANK', 'PACKAGE'];

function matches(rule: CommissionRuleTerms, target: CommissionTarget): boolean {
  switch (rule.scope) {
    case 'TEACHER_PACKAGE':
      return rule.teacherId === target.teacherId && rule.packageId === target.packageId;
    case 'TEACHER':
      return rule.teacherId === target.teacherId;
    case 'RANK':
      return target.rank !== null && rule.rank === target.rank;
    case 'PACKAGE':
      return rule.packageId === target.packageId;
  }
}

/**
 * The commission rate for an earning: the most specific active rule wins;
 * among rules of equal scope the newest wins; otherwise the global default.
 */
export function resolveCommission(
  rules: readonly CommissionRuleTerms[],
  target: CommissionTarget,
  defaultBasisPoints: number,
): ResolvedCommission {
  for (const scope of PRECEDENCE) {
    const winner = rules
      .filter((rule) => rule.active && rule.scope === scope && matches(rule, target))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    if (winner) {
      return { basisPoints: winner.basisPoints, source: scope, ruleId: winner.id };
    }
  }
  return { basisPoints: defaultBasisPoints, source: 'DEFAULT', ruleId: null };
}

export interface EarningSplit {
  readonly grossMinor: number;
  readonly commissionMinor: number;
  readonly netMinor: number;
}

/** Commission on the list-price share, rounded half up; the Ustad keeps the rest. */
export function splitEarning(grossMinor: number, basisPoints: number): EarningSplit {
  assertMinor(grossMinor);
  const commissionMinor = applyBasisPoints(grossMinor, basisPoints);
  return { grossMinor, commissionMinor, netMinor: grossMinor - commissionMinor };
}
