import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import type {
  CreatePaymentAccountBody,
  PaymentAccountView,
  UpdatePaymentAccountBody,
} from '../finance.contracts.js';
import { toPaymentAccountView } from './views.js';

/** The platform's receiving accounts, shown to payers as instructions (ARCHITECTURE §5.5). */
@Injectable()
export class PaymentAccountsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditFacade,
  ) {}

  async list(activeOnly: boolean): Promise<PaymentAccountView[]> {
    const accounts = await this.prisma.paymentAccount.findMany({
      ...(activeOnly ? { where: { active: true } } : {}),
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return accounts.map(toPaymentAccountView);
  }

  async create(actor: Actor, body: CreatePaymentAccountBody): Promise<PaymentAccountView> {
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.paymentAccount.create({
        data: {
          method: body.method,
          title: body.title,
          accountName: body.accountName,
          accountNumber: body.accountNumber,
          iban: body.iban ?? null,
          bankName: body.bankName ?? null,
          instructions: body.instructions || null,
          instructionsUr: body.instructionsUr || null,
          active: body.active,
          sortOrder: body.sortOrder,
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'payment_account.created',
          entityType: 'payment_account',
          entityId: account.id,
          metadata: { method: account.method, title: account.title },
        },
        tx,
      );
      return toPaymentAccountView(account);
    });
  }

  async update(
    actor: Actor,
    accountId: string,
    body: UpdatePaymentAccountBody,
  ): Promise<PaymentAccountView> {
    const existing = await this.prisma.paymentAccount.findUnique({ where: { id: accountId } });
    if (!existing) {
      throw new NotFoundError('payment-account-not-found', 'The payment account does not exist.');
    }
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.paymentAccount.update({
        where: { id: accountId },
        data: {
          ...(body.method !== undefined ? { method: body.method } : {}),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.accountName !== undefined ? { accountName: body.accountName } : {}),
          ...(body.accountNumber !== undefined ? { accountNumber: body.accountNumber } : {}),
          ...(body.iban !== undefined ? { iban: body.iban } : {}),
          ...(body.bankName !== undefined ? { bankName: body.bankName } : {}),
          ...(body.instructions !== undefined ? { instructions: body.instructions || null } : {}),
          ...(body.instructionsUr !== undefined
            ? { instructionsUr: body.instructionsUr || null }
            : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'payment_account.updated',
          entityType: 'payment_account',
          entityId: accountId,
          metadata: { changed: Object.keys(body) },
        },
        tx,
      );
      return toPaymentAccountView(account);
    });
  }
}
