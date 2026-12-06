import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { PayoutAccount, TeacherProfile } from '../../../generated/prisma/client.js';
import { FieldEncryption } from '../../../infrastructure/crypto/field-encryption.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { TeacherRepository } from '../infrastructure/teacher.repository.js';
import type { AddPayoutAccountBody, OwnPayoutAccountView } from '../teachers.contracts.js';

/** Profiles that may manage where their earnings go. Applicants use the application form. */
const MAY_MANAGE: ReadonlySet<TeacherProfile['status']> = new Set([
  'PENDING_AGREEMENT',
  'ACTIVE',
  'SUSPENDED',
]);

/**
 * The Ustad's own payout accounts (PRD §9). Accounts are added, never edited,
 * so a past payout keeps pointing at the account it was really paid to. Every
 * change is audited and announced to the Ustad, because a hijacked account
 * would redirect earnings.
 */
@Injectable()
export class PayoutAccountUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teachers: TeacherRepository,
    private readonly crypto: FieldEncryption,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  /** `GET /me/payout-accounts`: default first. */
  async list(actor: Actor): Promise<{ items: OwnPayoutAccountView[] }> {
    const teacher = await this.ownProfile(actor);
    const accounts = await this.prisma.payoutAccount.findMany({
      where: { teacherId: teacher.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return { items: accounts.map(toView) };
  }

  /** `POST /me/payout-accounts`. The first account is always the default. */
  async add(actor: Actor, body: AddPayoutAccountBody): Promise<OwnPayoutAccountView> {
    const teacher = await this.manageable(actor);
    const account = await this.prisma.$transaction(async (tx) => {
      const count = await tx.payoutAccount.count({ where: { teacherId: teacher.id } });
      const makeDefault = body.makeDefault || count === 0;
      if (makeDefault) {
        await tx.payoutAccount.updateMany({
          where: { teacherId: teacher.id, isDefault: true },
          data: { isDefault: false },
        });
      }
      const created = await tx.payoutAccount.create({
        data: {
          teacherId: teacher.id,
          method: body.method,
          accountTitle: body.accountTitle,
          accountNumberCiphertext: this.crypto.encrypt(body.accountNumber),
          accountLast4: body.accountNumber.slice(-4),
          bankName: body.bankName ?? null,
          isDefault: makeDefault,
        },
      });
      await this.announce(tx, actor, teacher, created, 'added');
      return created;
    });
    return toView(account);
  }

  /** `POST /me/payout-accounts/:id/default`: withdrawals use the default by convention. */
  async makeDefault(actor: Actor, accountId: string): Promise<OwnPayoutAccountView> {
    const teacher = await this.manageable(actor);
    const account = await this.prisma.$transaction(async (tx) => {
      const target = await tx.payoutAccount.findFirst({
        where: { id: accountId, teacherId: teacher.id },
      });
      if (!target) {
        throw new NotFoundError('payout-account-not-found', 'The payout account does not exist.');
      }
      if (target.isDefault) {
        return target;
      }
      await tx.payoutAccount.updateMany({
        where: { teacherId: teacher.id, isDefault: true },
        data: { isDefault: false },
      });
      const updated = await tx.payoutAccount.update({
        where: { id: target.id },
        data: { isDefault: true },
      });
      await this.announce(tx, actor, teacher, updated, 'made_default');
      return updated;
    });
    return toView(account);
  }

  private async announce(
    tx: Tx,
    actor: Actor,
    teacher: TeacherProfile,
    account: PayoutAccount,
    change: 'added' | 'made_default',
  ): Promise<void> {
    await this.audit.record(
      {
        actorId: actor.userId,
        action: change === 'added' ? 'payout_account.added' : 'payout_account.made_default',
        entityType: 'payout_account',
        entityId: account.id,
        metadata: { teacherId: teacher.id, method: account.method, last4: account.accountLast4 },
      },
      tx,
    );
    await this.events.publish(tx, 'teacher.payout_account_changed', {
      teacherId: teacher.id,
      userId: teacher.userId,
      accountLast4: account.accountLast4,
      change,
    });
  }

  private async manageable(actor: Actor): Promise<TeacherProfile> {
    const teacher = await this.ownProfile(actor);
    if (!MAY_MANAGE.has(teacher.status)) {
      throw new InvalidStateError(
        'teacher-not-active',
        teacher.status === 'APPLICANT'
          ? 'Set your payout account in your application.'
          : 'This Ustad profile is closed.',
        { status: teacher.status },
      );
    }
    return teacher;
  }

  private async ownProfile(actor: Actor): Promise<TeacherProfile> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    return teacher;
  }
}

function toView(account: PayoutAccount): OwnPayoutAccountView {
  return {
    id: account.id,
    method: account.method,
    accountTitle: account.accountTitle,
    accountLast4: account.accountLast4,
    bankName: account.bankName,
    isDefault: account.isDefault,
    verifiedAt: account.verifiedAt?.toISOString() ?? null,
    createdAt: account.createdAt.toISOString(),
  };
}
