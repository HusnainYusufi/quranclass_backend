import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { BookingType, Coupon } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { type CouponRejection, evaluateCoupon } from '../domain/coupon-rules.js';
import type { CouponQuote } from '../finance.facade.js';
import type { CouponView, CreateCouponBody, UpdateCouponBody } from '../finance.contracts.js';
import { toCouponView } from './views.js';

const REASON_TEXT: Record<CouponRejection | 'not-found', string> = {
  'not-found': 'This coupon code does not exist.',
  inactive: 'This coupon is no longer active.',
  'not-started': 'This coupon is not valid yet.',
  expired: 'This coupon has expired.',
  'booking-type': 'This coupon does not apply to this kind of booking.',
  currency: 'This coupon is in a different currency.',
  exhausted: 'This coupon has been used up.',
  'user-limit': 'You have already used this coupon.',
  'nothing-to-discount': 'There is nothing to discount.',
};

function couponInvalid(reason: CouponRejection | 'not-found'): InvalidInputError {
  return new InvalidInputError('coupon-invalid', REASON_TEXT[reason], { reason });
}

export interface CouponUse {
  readonly code: string;
  readonly userId: string;
  readonly bookingType: BookingType;
  readonly subtotalMinor: number;
  readonly currency: string;
}

/** Coupons: quotes, redemption inside invoice creation, and admin management. */
@Injectable()
export class CouponService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditFacade,
  ) {}

  /** Checks a coupon without redeeming it. */
  async quote(use: CouponUse): Promise<CouponQuote> {
    const coupon = await this.prisma.coupon.findUnique({ where: { code: normalize(use.code) } });
    if (!coupon) {
      throw couponInvalid('not-found');
    }
    const userRedemptions = await this.prisma.couponRedemption.count({
      where: { couponId: coupon.id, userId: use.userId },
    });
    return this.decide(coupon, use, userRedemptions);
  }

  /**
   * Redeems a coupon for an invoice in the caller's transaction. The coupon
   * row is locked, so concurrent redemptions cannot exceed either limit.
   */
  async redeem(tx: Tx, use: CouponUse): Promise<CouponQuote> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM coupons WHERE code = ${normalize(use.code)} FOR UPDATE`;
    const id = rows[0]?.id;
    if (!id) {
      throw couponInvalid('not-found');
    }
    const coupon = await tx.coupon.findUniqueOrThrow({ where: { id } });
    const userRedemptions = await tx.couponRedemption.count({
      where: { couponId: coupon.id, userId: use.userId },
    });
    const quote = this.decide(coupon, use, userRedemptions);
    await tx.coupon.update({ where: { id }, data: { redeemedCount: { increment: 1 } } });
    return quote;
  }

  /** Records the redemption once the invoice exists. */
  async recordRedemption(
    tx: Tx,
    input: { couponId: string; userId: string; invoiceId: string; discountMinor: number },
  ): Promise<void> {
    await tx.couponRedemption.create({ data: input });
  }

  /** Gives a coupon use back when its invoice is voided. */
  async release(tx: Tx, invoiceId: string): Promise<void> {
    const redemption = await tx.couponRedemption.findUnique({ where: { invoiceId } });
    if (!redemption) {
      return;
    }
    await tx.couponRedemption.delete({ where: { invoiceId } });
    await tx.$executeRaw`
      UPDATE coupons SET redeemed_count = redeemed_count - 1, updated_at = now()
      WHERE id = ${redemption.couponId}::uuid AND redeemed_count > 0`;
  }

  async list(cursor: string | undefined, limit: number): Promise<Page<CouponView>> {
    const rows = await this.prisma.coupon.findMany({
      ...(cursor ? { where: { id: { lt: cursor } } } : {}),
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
    const page = toPage(rows, limit);
    return { items: page.items.map(toCouponView), nextCursor: page.nextCursor };
  }

  async create(actor: Actor, body: CreateCouponBody): Promise<CouponView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const coupon = await tx.coupon.create({
          data: {
            code: body.code,
            description: body.description ?? null,
            kind: body.kind,
            percentBasisPoints: body.kind === 'PERCENT' ? body.percentBasisPoints : null,
            amountMinor: body.kind === 'FIXED' ? body.amountMinor : null,
            bookingTypes: body.bookingTypes,
            maxRedemptions: body.maxRedemptions,
            perUserLimit: body.perUserLimit,
            validFrom: body.validFrom,
            validUntil: body.validUntil,
            active: body.active,
            createdById: actor.userId,
          },
        });
        await this.record(actor, 'coupon.created', coupon.id, tx, { code: coupon.code });
        return toCouponView(coupon);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('coupon-code-taken', 'A coupon with this code already exists.');
      }
      throw error;
    }
  }

  async update(actor: Actor, id: string, body: UpdateCouponBody): Promise<CouponView> {
    const existing = await this.prisma.coupon.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError('coupon-not-found', 'The coupon does not exist.');
    }
    const validFrom = body.validFrom === undefined ? existing.validFrom : body.validFrom;
    const validUntil = body.validUntil === undefined ? existing.validUntil : body.validUntil;
    if (validFrom && validUntil && validFrom >= validUntil) {
      throw new InvalidInputError('coupon-window-invalid', 'validUntil must be after validFrom.');
    }
    if (
      body.maxRedemptions !== undefined &&
      body.maxRedemptions !== null &&
      body.maxRedemptions < existing.redeemedCount
    ) {
      throw new InvalidInputError(
        'coupon-limit-below-use',
        'The limit cannot be lower than the redemptions already made.',
        { redeemedCount: existing.redeemedCount },
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const coupon = await tx.coupon.update({
        where: { id },
        data: {
          ...(body.description !== undefined ? { description: body.description || null } : {}),
          ...(body.maxRedemptions !== undefined ? { maxRedemptions: body.maxRedemptions } : {}),
          ...(body.perUserLimit !== undefined ? { perUserLimit: body.perUserLimit } : {}),
          ...(body.validFrom !== undefined ? { validFrom: body.validFrom } : {}),
          ...(body.validUntil !== undefined ? { validUntil: body.validUntil } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
        },
      });
      await this.record(actor, 'coupon.updated', id, tx, {
        changed: Object.keys(body),
      });
      return toCouponView(coupon);
    });
  }

  private decide(coupon: Coupon, use: CouponUse, userRedemptions: number): CouponQuote {
    const decision = evaluateCoupon(coupon, {
      now: new Date(),
      bookingType: use.bookingType,
      subtotalMinor: use.subtotalMinor,
      currency: use.currency,
      userRedemptions,
    });
    if (!decision.ok) {
      throw couponInvalid(decision.reason);
    }
    return { couponId: coupon.id, code: coupon.code, discountMinor: decision.discountMinor };
  }

  private record(
    actor: Actor,
    action: string,
    couponId: string,
    tx: Tx,
    metadata: Record<string, string | string[]>,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'coupon', entityId: couponId, metadata },
      tx,
    );
  }
}

function normalize(code: string): string {
  return code.trim().toUpperCase();
}
