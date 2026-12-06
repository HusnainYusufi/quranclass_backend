import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { type ResolvedCommission, resolveCommission } from '../domain/commission.js';
import type {
  CommissionOverview,
  CommissionRuleView,
  CreateCommissionRuleBody,
  UpdateCommissionRuleBody,
} from '../finance.contracts.js';
import { toCommissionRuleView } from './views.js';

/** Commission rates: the global setting plus overrides (ARCHITECTURE §5.6). */
@Injectable()
export class CommissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsFacade,
    private readonly teachers: TeachersFacade,
    private readonly audit: AuditFacade,
  ) {}

  async resolve(teacherId: string, packageId: string, tx?: Tx): Promise<ResolvedCommission> {
    const [teacher, defaultBasisPoints, rules] = await Promise.all([
      this.teachers.findSummary(teacherId),
      this.settings.get('finance.commissionBasisPoints'),
      (tx ?? this.prisma).commissionRule.findMany({
        where: {
          active: true,
          OR: [{ teacherId }, { packageId }, { scope: 'RANK' }],
        },
      }),
    ]);
    return resolveCommission(
      rules,
      { teacherId, packageId, rank: teacher?.rank ?? null },
      defaultBasisPoints,
    );
  }

  async overview(): Promise<CommissionOverview> {
    const [defaultBasisPoints, rules] = await Promise.all([
      this.settings.get('finance.commissionBasisPoints'),
      this.prisma.commissionRule.findMany({ orderBy: [{ active: 'desc' }, { createdAt: 'desc' }] }),
    ]);
    return { defaultBasisPoints, rules: rules.map(toCommissionRuleView) };
  }

  async create(actor: Actor, body: CreateCommissionRuleBody): Promise<CommissionRuleView> {
    if (body.teacherId && !(await this.teachers.findSummary(body.teacherId))) {
      throw new NotFoundError('teacher-not-found', 'The Ustad does not exist.');
    }
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.commissionRule.create({
        data: {
          scope: body.scope,
          teacherId: body.teacherId ?? null,
          packageId: body.packageId ?? null,
          rank: body.rank ?? null,
          basisPoints: body.basisPoints,
          note: body.note || null,
          createdById: actor.userId,
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'commission_rule.created',
          entityType: 'commission_rule',
          entityId: rule.id,
          metadata: { scope: rule.scope, basisPoints: rule.basisPoints },
        },
        tx,
      );
      return toCommissionRuleView(rule);
    });
  }

  async update(
    actor: Actor,
    ruleId: string,
    body: UpdateCommissionRuleBody,
  ): Promise<CommissionRuleView> {
    const existing = await this.prisma.commissionRule.findUnique({ where: { id: ruleId } });
    if (!existing) {
      throw new NotFoundError('commission-rule-not-found', 'The commission rule does not exist.');
    }
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.commissionRule.update({
        where: { id: ruleId },
        data: {
          ...(body.basisPoints !== undefined ? { basisPoints: body.basisPoints } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.note !== undefined ? { note: body.note || null } : {}),
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'commission_rule.updated',
          entityType: 'commission_rule',
          entityId: ruleId,
          metadata: {
            from: { basisPoints: existing.basisPoints, active: existing.active },
            to: { basisPoints: rule.basisPoints, active: rule.active },
          },
        },
        tx,
      );
      return toCommissionRuleView(rule);
    });
  }
}
