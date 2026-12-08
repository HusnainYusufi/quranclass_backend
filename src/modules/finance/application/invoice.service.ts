import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { hasStaffPermission } from '../../../common/auth/staff-access.js';
import {
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Env } from '../../../config/env.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { NumberSequences } from '../../../infrastructure/numbering/number-sequences.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { VOIDABLE_STATUSES } from '../domain/invoice-rules.js';
import type { InvoiceSummary, NewInvoice } from '../finance.facade.js';
import type {
  AdminInvoiceListQuery,
  InvoiceDetailView,
  InvoiceListQuery,
  InvoiceView,
} from '../finance.contracts.js';
import { CouponService } from './coupon.service.js';
import { toInvoiceSummary, toInvoiceView, toPaymentView } from './views.js';

const withCoupon = { coupon: { select: { code: true } } } satisfies Prisma.InvoiceInclude;

/** Invoices: created by booking through the facade, read by payers and staff. */
@Injectable()
export class InvoiceService {
  private readonly staffMfaRequired: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly coupons: CouponService,
    private readonly numbers: NumberSequences,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly teachers: TeachersFacade,
    private readonly identity: IdentityFacade,
    config: ConfigService<Env, true>,
  ) {
    this.staffMfaRequired = config.get('STAFF_MFA_REQUIRED', { infer: true });
  }

  async create(tx: Tx, input: NewInvoice): Promise<InvoiceSummary> {
    if (!Number.isSafeInteger(input.subtotalMinor) || input.subtotalMinor < 0) {
      throw new InvalidInputError('invoice-amount-invalid', 'The invoice amount is invalid.');
    }
    let coupon: { couponId: string; discountMinor: number } | null = null;
    if (input.couponCode) {
      if (!input.bookingType) {
        throw new InvalidInputError('coupon-invalid', 'Coupons apply to bookings only.', {
          reason: 'booking-type',
        });
      }
      coupon = await this.coupons.redeem(tx, {
        code: input.couponCode,
        userId: input.payerId,
        bookingType: input.bookingType,
        subtotalMinor: input.subtotalMinor,
        currency: input.currency,
      });
    }
    const discountMinor = coupon?.discountMinor ?? 0;
    const totalMinor = input.subtotalMinor - discountMinor;
    const now = new Date();
    const free = totalMinor === 0;
    const invoice = await tx.invoice.create({
      data: {
        number: await this.numbers.yearly(tx, 'INV', now),
        payerId: input.payerId,
        bookingId: input.bookingId,
        periodId: input.periodId,
        teacherId: input.teacherId,
        description: input.description,
        subtotalMinor: input.subtotalMinor,
        discountMinor,
        totalMinor,
        currency: input.currency,
        couponId: coupon?.couponId ?? null,
        dueAt: input.dueAt,
        status: free ? 'PAID' : 'UNPAID',
        paidAt: free ? now : null,
      },
    });
    if (coupon) {
      await this.coupons.recordRedemption(tx, {
        couponId: coupon.couponId,
        userId: input.payerId,
        invoiceId: invoice.id,
        discountMinor,
      });
    }
    await this.events.publish(tx, 'invoice.created', {
      invoiceId: invoice.id,
      payerId: invoice.payerId,
      totalMinor,
      currency: invoice.currency,
      dueAt: invoice.dueAt.toISOString(),
      bookingId: invoice.bookingId,
      periodId: invoice.periodId,
    });
    if (free) {
      // Nothing to collect (free trial or a full discount): paid at once.
      await this.events.publish(tx, 'invoice.paid', {
        invoiceId: invoice.id,
        payerId: invoice.payerId,
        bookingId: invoice.bookingId,
        periodId: invoice.periodId,
        paymentId: null,
      });
    }
    return toInvoiceSummary(invoice);
  }

  async findSummary(invoiceId: string, tx?: Tx): Promise<InvoiceSummary | null> {
    const invoice = await (tx ?? this.prisma).invoice.findUnique({ where: { id: invoiceId } });
    return invoice ? toInvoiceSummary(invoice) : null;
  }

  async findForPeriod(periodId: string, tx?: Tx): Promise<InvoiceSummary | null> {
    const invoice = await (tx ?? this.prisma).invoice.findUnique({ where: { periodId } });
    return invoice ? toInvoiceSummary(invoice) : null;
  }

  async forBooking(bookingId: string, tx?: Tx): Promise<InvoiceSummary[]> {
    const invoices = await (tx ?? this.prisma).invoice.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'asc' },
    });
    return invoices.map(toInvoiceSummary);
  }

  /** Voids an unpaid invoice and gives back its coupon use. Idempotent. */
  async void(tx: Tx, invoiceId: string, reason: string): Promise<void> {
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) {
      throw new NotFoundError('invoice-not-found', 'The invoice does not exist.');
    }
    if (invoice.status === 'VOID') {
      return;
    }
    const { count } = await tx.invoice.updateMany({
      where: { id: invoiceId, status: { in: [...VOIDABLE_STATUSES] } },
      data: { status: 'VOID', voidedAt: new Date(), voidReason: reason },
    });
    if (count === 0) {
      throw new InvalidStateError('invoice-not-voidable', 'Only an unpaid invoice can be voided.', {
        status: invoice.status,
      });
    }
    await this.coupons.release(tx, invoiceId);
    await this.audit.record(
      {
        actorId: null,
        action: 'invoice.voided',
        entityType: 'invoice',
        entityId: invoiceId,
        metadata: { reason },
      },
      tx,
    );
  }

  async listMine(actor: Actor, query: InvoiceListQuery): Promise<Page<InvoiceView>> {
    return this.list(
      { payerId: actor.userId, ...(query.status ? { status: query.status } : {}) },
      query,
    );
  }

  async listAdmin(query: AdminInvoiceListQuery): Promise<Page<InvoiceView>> {
    return this.list(
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.payerId ? { payerId: query.payerId } : {}),
        ...(query.bookingId ? { bookingId: query.bookingId } : {}),
        ...(query.q
          ? {
              OR: [
                { number: { contains: query.q, mode: 'insensitive' as const } },
                { payerId: { in: await this.identity.findUserIdsMatching(query.q) } },
              ],
            }
          : {}),
      },
      query,
    );
  }

  /** The payer, or staff who verify payments. Others get 404 so IDs leak nothing. */
  async getForActor(actor: Actor, invoiceId: string): Promise<InvoiceDetailView> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { ...withCoupon, payments: { orderBy: { createdAt: 'desc' } } },
    });
    if (
      !invoice ||
      (invoice.payerId !== actor.userId &&
        !hasStaffPermission(actor, this.staffMfaRequired, Permission.PaymentsVerify))
    ) {
      throw new NotFoundError('invoice-not-found', 'The invoice does not exist.');
    }
    const names = await this.teacherNames([invoice.teacherId]);
    return {
      ...toInvoiceView(invoice, names.get(invoice.teacherId ?? '') ?? null),
      payments: invoice.payments.map(toPaymentView),
    };
  }

  private async list(
    where: Prisma.InvoiceWhereInput,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<Page<InvoiceView>> {
    const rows = await this.prisma.invoice.findMany({
      where: { ...where, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
      include: withCoupon,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const names = await this.teacherNames(page.items.map((invoice) => invoice.teacherId));
    return {
      items: page.items.map((invoice) =>
        toInvoiceView(invoice, names.get(invoice.teacherId ?? '') ?? null),
      ),
      nextCursor: page.nextCursor,
    };
  }

  private async teacherNames(
    teacherIds: readonly (string | null)[],
  ): Promise<ReadonlyMap<string, string>> {
    const ids = teacherIds.filter((id): id is string => id !== null);
    if (ids.length === 0) {
      return new Map();
    }
    const teachers = await this.teachers.findSummaries(ids);
    return new Map([...teachers].map(([id, teacher]) => [id, teacher.displayName]));
  }
}
