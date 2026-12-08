import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Actor } from '../../../common/auth/principal.js';
import {
  DomainError,
  InvalidInputError,
  InvalidStateError,
} from '../../../common/errors/domain-error.js';
import { utcToZoned } from '../../../common/time/zoned.js';
import { CatalogFacade } from '../../catalog/index.js';
import { FinanceFacade } from '../../finance/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StudentsFacade } from '../../students/index.js';
import type { AgreementPreviewBody, AgreementPreviewView } from '../schedule.contracts.js';
import { holdUntil } from '../domain/schedule.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { AgreementTermsService } from './agreement-terms.service.js';
import { BookingParties, requestNotFound } from './parties.js';
import { PricingService } from './pricing.service.js';
import { RequestUseCases } from './request.use-cases.js';
import { parseWeeklySlots } from './views.js';

const HOUR_MS = 3_600_000;

const pricingSnapshotSchema = z.object({
  sessionCount: z.int().min(1),
  packageKey: z.string(),
  packageName: z.string(),
});

/**
 * The agreement a booking would carry, before anyone commits (PRD §8): the
 * learner reads it before sending a request, and the Ustad reads it before
 * accepting one. Nothing is stored.
 */
@Injectable()
export class AgreementPreviewUseCases {
  constructor(
    private readonly pricing: PricingService,
    private readonly requests: RequestUseCases,
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
    private readonly agreementTerms: AgreementTermsService,
    private readonly catalog: CatalogFacade,
    private readonly finance: FinanceFacade,
    private readonly identity: IdentityFacade,
    private readonly students: StudentsFacade,
    private readonly settings: SettingsFacade,
  ) {}

  /** `POST /bookings/agreement-preview`: same body and checks as sending the request. */
  async forNewRequest(actor: Actor, body: AgreementPreviewBody): Promise<AgreementPreviewView> {
    const { learner, teacher, pkg, quote } = await this.pricing.offer(actor, body);
    const user = await this.identity.findUser(actor.userId);
    const timezone = body.timezone ?? user?.timezone;
    if (!timezone) {
      throw new InvalidInputError('timezone-required', 'Choose the time zone of the class times.');
    }
    const now = new Date();
    const leadHours = await this.settings.get('booking.minLeadHours');
    const plan = await this.requests.plan(body, {
      type: pkg.type,
      sessionsPerWeek: pkg.sessionsPerWeek,
      count: quote.sessionCount,
      durationMinutes: quote.durationMinutes,
      timezone,
      teacherId: teacher.id,
      studentId: learner.id,
      notBefore: new Date(now.getTime() + leadHours * HOUR_MS),
      now,
    });
    const discount = body.couponCode
      ? await this.couponDiscount(body.couponCode, actor.userId, pkg.type, quote.subtotalMinor)
      : null;
    const first = plan.starts[0];
    const last = plan.starts.at(-1);
    if (!first || !last) {
      throw new InvalidInputError('schedule-unavailable', 'No class times were chosen.');
    }
    const { version, terms } = await this.agreementTerms.build({
      ustad: { teacherId: teacher.id, displayName: teacher.displayName },
      learner: { studentId: learner.id, fullName: learner.fullName },
      payer: { userId: actor.userId, fullName: user?.fullName ?? '' },
      course: {
        specialization: body.specialization,
        level: body.level ?? learner.currentLevel,
        packageKey: pkg.key,
        packageName: pkg.name,
        type: pkg.type,
      },
      schedule: {
        timezone,
        durationMinutes: quote.durationMinutes,
        weeklySlots: plan.weeklySlots,
        sessionStarts: plan.starts,
        sessionsPerPeriod: plan.starts.length,
      },
      fees: {
        currency: teacher.currency,
        subtotalMinor: quote.subtotalMinor,
        discountMinor: discount?.discountMinor ?? 0,
        totalMinor: quote.subtotalMinor - (discount?.discountMinor ?? 0),
        couponCode: discount?.code ?? null,
      },
      validity: {
        firstSessionOn: utcToZoned(first, timezone).date,
        periodEndsOn: utcToZoned(last, timezone).date,
        autoRenew: pkg.type === 'MONTHLY',
      },
      payment: { dueBy: null },
    });
    return { version, terms: terms as unknown as Record<string, unknown> };
  }

  /**
   * `GET /bookings/requests/:id/agreement-preview`: what accepting this
   * pending request now would create. The Ustad reads it before accepting;
   * the requester may read it too.
   */
  async forRequest(actor: Actor, requestId: string): Promise<AgreementPreviewView> {
    const request = await this.repository.findRequest(requestId);
    if (!request) {
      throw requestNotFound();
    }
    await this.parties.requireRole(
      actor,
      {
        payerId: request.requestedById,
        studentId: request.studentId,
        teacherId: request.teacherId,
      },
      requestNotFound,
    );
    if (request.status !== 'PENDING') {
      throw new InvalidStateError('request-not-pending', 'This request is no longer pending.', {
        status: request.status,
      });
    }
    const snapshot = pricingSnapshotSchema.safeParse(request.pricing);
    const pkg = await this.catalog.findPackage(request.packageId);
    if (!snapshot.success || !pkg) {
      throw new InvalidStateError('request-invalid', 'This request can no longer be accepted.');
    }
    const now = new Date();
    const weeklySlots = parseWeeklySlots(request.weeklySlots);
    const starts = await this.requests.acceptedStarts(
      request,
      weeklySlots,
      snapshot.data.sessionCount,
      now,
    );
    const first = starts[0];
    const last = starts.at(-1);
    if (!first || !last) {
      throw new InvalidStateError('schedule-unavailable', 'No class times are left to book.');
    }
    const [teacher, learners, contacts, holdHours] = await Promise.all([
      this.parties.teacherSummary(request.teacherId),
      this.students.findSummaries([request.studentId]),
      this.identity.findContacts([request.requestedById]),
      this.settings.get('booking.paymentHoldHours'),
    ]);
    const { version, terms } = await this.agreementTerms.build({
      ustad: { teacherId: request.teacherId, displayName: teacher?.displayName ?? '' },
      learner: {
        studentId: request.studentId,
        fullName: learners.get(request.studentId)?.fullName ?? '',
      },
      payer: {
        userId: request.requestedById,
        fullName: contacts.get(request.requestedById)?.fullName ?? '',
      },
      course: {
        specialization: request.specialization,
        level: request.level,
        packageKey: pkg.key,
        packageName: pkg.name,
        type: request.type,
      },
      schedule: {
        timezone: request.timezone,
        durationMinutes: request.durationMinutes,
        weeklySlots,
        sessionStarts: starts,
        sessionsPerPeriod: starts.length,
      },
      fees: {
        currency: request.currency,
        subtotalMinor: request.subtotalMinor,
        discountMinor: request.discountMinor,
        totalMinor: request.totalMinor,
        couponCode: request.couponCode,
      },
      validity: {
        firstSessionOn: utcToZoned(first, request.timezone).date,
        periodEndsOn: utcToZoned(last, request.timezone).date,
        autoRenew: request.type === 'MONTHLY',
      },
      payment: { dueBy: holdUntil(now, holdHours, first) },
    });
    return { version, terms: terms as unknown as Record<string, unknown> };
  }

  /** A coupon that does not apply simply gives no discount in a preview. */
  private async couponDiscount(
    code: string,
    userId: string,
    type: Parameters<FinanceFacade['quoteCoupon']>[2],
    subtotalMinor: number,
  ): Promise<{ code: string; discountMinor: number } | null> {
    try {
      const coupon = await this.finance.quoteCoupon(code, userId, type, subtotalMinor);
      return { code: coupon.code, discountMinor: Math.min(coupon.discountMinor, subtotalMinor) };
    } catch (error) {
      if (error instanceof DomainError && error.kind === 'invalid_input') {
        return null;
      }
      throw error;
    }
  }
}
