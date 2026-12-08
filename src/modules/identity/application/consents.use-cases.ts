import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import type { ConsentType } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import {
  ACCEPTABLE_CONSENTS,
  type AcceptConsentsBody,
  type ConsentOverview,
} from '../identity.contracts.js';
import { ConsentRepository } from '../infrastructure/consent.repository.js';
import { UserRepository } from '../infrastructure/user.repository.js';

type Acceptable = (typeof ACCEPTABLE_CONSENTS)[number];

/** Settings keys holding the version in force for each consent type. */
const VERSION_KEYS = {
  TERMS: 'legal.termsVersion',
  PRIVACY: 'legal.privacyVersion',
  CLASS_MONITORING: 'legal.monitoringVersion',
  GUARDIAN: 'legal.guardianConsentVersion',
  TEACHER_AGREEMENT: 'legal.teacherAgreementVersion',
  CODE_OF_CONDUCT: 'legal.codeOfConductVersion',
} as const satisfies Record<ConsentType, string>;

/**
 * Only the class-monitoring consent can be withdrawn on its own: classes are
 * observed (disclosed, PRD §11), so withdrawing it pauses joining classes.
 * Terms and privacy end by closing the account; a guardian's consent ends by
 * archiving or unlinking the child.
 */
const WITHDRAWABLE: ReadonlySet<ConsentType> = new Set(['CLASS_MONITORING']);

/** View, re-accept and withdraw consents (PRD §28; parents for their children too). */
@Injectable()
export class ConsentsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consents: ConsentRepository,
    private readonly users: UserRepository,
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
  ) {}

  async overview(actor: Actor): Promise<ConsentOverview> {
    return this.overviewFor(actor.userId, !actor.isStaff);
  }

  /** Also used by staff screens, where `required` is informational. */
  async overviewFor(userId: string, customer = true): Promise<ConsentOverview> {
    const [rows, versions, user] = await Promise.all([
      this.consents.listInvolving(userId),
      this.currentVersions(),
      this.users.findById(userId),
    ]);
    const items = rows.map((row) => ({
      id: row.id,
      type: row.type,
      version: row.version,
      subjectUserId: row.subjectUserId,
      subjectName: row.subject.fullName,
      aboutMe: row.subjectUserId === userId,
      grantedByMe: row.grantedById === userId,
      createdAt: row.createdAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString() ?? null,
      current: row.version === versions[row.type],
      withdrawable:
        row.revokedAt === null &&
        WITHDRAWABLE.has(row.type) &&
        (row.subjectUserId === userId || row.grantedById === userId),
    }));
    const onboarded = user !== null && user.onboardedAt !== null;
    const required = customer && onboarded ? await this.requiredFor(userId, versions) : [];
    return { items, required };
  }

  /** `POST /me/consents`: accepts the current versions of the given policies. */
  async accept(
    actor: Actor,
    body: AcceptConsentsBody,
    client: ClientMeta,
  ): Promise<ConsentOverview> {
    const versions = await this.currentVersions();
    const types = [...new Set(body.types)];
    await this.prisma.$transaction(async (tx) => {
      await this.consents.record(
        types.map((type) => ({
          subjectUserId: actor.userId,
          grantedById: actor.userId,
          type,
          version: versions[type],
          ...client,
        })),
        tx,
      );
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'consent.accepted',
          entityType: 'user',
          entityId: actor.userId,
          metadata: { types, versions: types.map((type) => versions[type]) },
        },
        tx,
      );
    });
    return this.overview(actor);
  }

  /** `POST /me/consents/:id/withdraw`: about the caller, or given by them for a child. */
  async withdraw(actor: Actor, consentId: string): Promise<ConsentOverview> {
    const record = await this.consents.findById(consentId);
    if (!record || (record.subjectUserId !== actor.userId && record.grantedById !== actor.userId)) {
      throw new NotFoundError('consent-not-found', 'The consent does not exist.');
    }
    if (record.revokedAt) {
      throw new InvalidStateError('consent-withdrawn', 'This consent was already withdrawn.');
    }
    if (!WITHDRAWABLE.has(record.type)) {
      throw new InvalidStateError(
        'consent-not-withdrawable',
        'This consent cannot be withdrawn on its own. Close the account, or archive the child profile, instead.',
        { type: record.type },
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await this.consents.revokeType(record.subjectUserId, record.type, new Date(), tx);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'consent.withdrawn',
          entityType: 'user',
          entityId: record.subjectUserId,
          metadata: { type: record.type, version: record.version },
        },
        tx,
      );
    });
    return this.overview(actor);
  }

  private async requiredFor(
    userId: string,
    versions: Record<ConsentType, string>,
  ): Promise<ConsentOverview['required']> {
    const active = await this.consents.activeBySubject(userId);
    return ACCEPTABLE_CONSENTS.filter(
      (type: Acceptable) => active.get(type)?.version !== versions[type],
    ).map((type) => ({ type, version: versions[type] }));
  }

  private async currentVersions(): Promise<Record<ConsentType, string>> {
    const entries = await Promise.all(
      (Object.entries(VERSION_KEYS) as [ConsentType, (typeof VERSION_KEYS)[ConsentType]][]).map(
        async ([type, key]) => [type, await this.settings.get(key)] as const,
      ),
    );
    return Object.fromEntries(entries) as Record<ConsentType, string>;
  }
}
