import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { DomainError, InvalidStateError } from '../../../common/errors/domain-error.js';
import { CatalogFacade, type PackageView, type PriceQuote } from '../../catalog/index.js';
import { FinanceFacade } from '../../finance/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { type StudentSummary, StudentsFacade } from '../../students/index.js';
import { type BookableTeacher, TeachersFacade } from '../../teachers/index.js';
import type { QuoteQuery, QuoteView } from '../booking.contracts.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';

export interface PricedOffer {
  readonly learner: StudentSummary;
  readonly teacher: BookableTeacher;
  readonly pkg: PackageView;
  readonly quote: PriceQuote;
}

export interface CouponResult {
  readonly code: string;
  readonly valid: boolean;
  readonly discountMinor: number;
  readonly reason: string | null;
}

/** Prices a package for a learner and an Ustad, with trial and coupon rules. */
@Injectable()
export class PricingService {
  constructor(
    private readonly students: StudentsFacade,
    private readonly teachers: TeachersFacade,
    private readonly catalog: CatalogFacade,
    private readonly finance: FinanceFacade,
    private readonly settings: SettingsFacade,
    private readonly repository: BookingRepository,
  ) {}

  async offer(
    actor: Actor,
    input: { teacherId: string; packageId: string; studentId?: string | undefined },
  ): Promise<PricedOffer> {
    const learner = await this.students.resolveForActor(actor, input.studentId);
    const teacher = await this.teachers.getBookable(input.teacherId, true);
    const pkg = await this.catalog.getActivePackage(input.packageId);
    if (pkg.type === 'TRIAL') {
      await this.assertTrialAllowed(learner.id, teacher);
    }
    const quote = await this.catalog.quote(pkg, teacher);
    return { learner, teacher, pkg, quote };
  }

  /** PRD §8 and §40: trials are a setting, offered per Ustad, limited per learner. */
  async assertTrialAllowed(studentId: string, teacher: BookableTeacher): Promise<void> {
    const [enabled, perStudent] = await Promise.all([
      this.settings.get('trial.enabled'),
      this.settings.get('trial.perStudent'),
    ]);
    if (!enabled || !teacher.offersTrial) {
      throw new InvalidStateError('trial-not-available', 'Trial classes are not available here.');
    }
    if ((await this.repository.countTrials(studentId)) >= perStudent) {
      throw new InvalidStateError(
        'trial-already-used',
        'This learner has already had their trial class.',
        { perStudent },
      );
    }
  }

  /** Checks a coupon without failing the caller; used by the price preview. */
  async previewCoupon(code: string, payerId: string, offer: PricedOffer): Promise<CouponResult> {
    try {
      const coupon = await this.finance.quoteCoupon(
        code,
        payerId,
        offer.pkg.type,
        offer.quote.subtotalMinor,
      );
      return { code: coupon.code, valid: true, discountMinor: coupon.discountMinor, reason: null };
    } catch (error) {
      if (error instanceof DomainError && error.kind === 'invalid_input') {
        const reason =
          typeof error.details?.['reason'] === 'string' ? error.details['reason'] : error.code;
        return { code, valid: false, discountMinor: 0, reason };
      }
      throw error;
    }
  }

  async quote(actor: Actor, query: QuoteQuery): Promise<QuoteView> {
    const offer = await this.offer(actor, query);
    const coupon = query.couponCode
      ? await this.previewCoupon(query.couponCode, actor.userId, offer)
      : null;
    const discount = Math.min(coupon?.discountMinor ?? 0, offer.quote.subtotalMinor);
    return {
      package: {
        id: offer.pkg.id,
        key: offer.pkg.key,
        name: offer.pkg.name,
        nameUr: offer.pkg.nameUr,
        type: offer.pkg.type,
        sessionsPerWeek: offer.pkg.sessionsPerWeek,
      },
      durationMinutes: offer.quote.durationMinutes,
      sessionCount: offer.quote.sessionCount,
      currency: offer.teacher.currency,
      subtotalMinor: offer.quote.subtotalMinor,
      discountMinor: discount,
      totalMinor: offer.quote.subtotalMinor - discount,
      coupon,
    };
  }
}
