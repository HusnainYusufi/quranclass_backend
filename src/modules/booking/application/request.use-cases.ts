import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  DomainError,
  InvalidInputError,
  InvalidStateError,
} from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import {
  dateOnly,
  type Interval,
  toIsoDate,
  utcToZoned,
  zonedToUtc,
} from '../../../common/time/zoned.js';
import type { BookingRequest, Prisma, SessionKind } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { isUniqueViolation, postgresCode } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { CatalogFacade } from '../../catalog/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade } from '../../finance/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SchedulingFacade } from '../../scheduling/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StudentsFacade } from '../../students/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import type { BookingRequestView, CreateBookingBody, DeclineBody } from '../booking.contracts.js';
import { buildAgreementTerms } from '../domain/agreement-terms.js';
import {
  checkWeeklySlots,
  generateStarts,
  hasInternalOverlap,
  holdUntil,
  sessionInterval,
  type WeeklySlot,
} from '../domain/schedule.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { AgreementTermsService } from './agreement-terms.service.js';
import { BookingParties, requestNotFound } from './parties.js';
import { PricingService } from './pricing.service.js';
import { BookingViews, parseWeeklySlots } from './views.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** How far ahead single classes may be requested. */
const MAX_AHEAD_DAYS = 60;
/** How long to look for enough free dates to fill one monthly period. */
const PERIOD_SEARCH_DAYS = 84;
/** At acceptance, classes must still be at least this far away. */
const ACCEPT_MIN_LEAD_MS = 2 * HOUR_MS;

/** Stored with the price snapshot; read back at acceptance. */
const pricingSnapshotSchema = z.object({
  sessionCount: z.int().min(1),
  durationMinutes: z.int(),
  packageKey: z.string(),
  packageName: z.string(),
  sessionsPerWeek: z.int(),
});

/** Booking requests: create, withdraw, accept, decline (PRD §8). */
@Injectable()
export class RequestUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
    private readonly pricing: PricingService,
    private readonly views: BookingViews,
    private readonly catalog: CatalogFacade,
    private readonly classes: ClassesFacade,
    private readonly scheduling: SchedulingFacade,
    private readonly finance: FinanceFacade,
    private readonly identity: IdentityFacade,
    private readonly students: StudentsFacade,
    private readonly teachers: TeachersFacade,
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
    private readonly agreementTerms: AgreementTermsService,
  ) {}

  /** `POST /bookings`: a request to an Ustad with a price snapshot. */
  async create(actor: Actor, body: CreateBookingBody): Promise<BookingRequestView> {
    const offer = await this.pricing.offer(actor, body);
    if (!offer.teacher.specializations.includes(body.specialization)) {
      throw new InvalidInputError(
        'specialization-not-offered',
        'This Ustad does not teach that program.',
        { offered: offer.teacher.specializations },
      );
    }
    const { learner, teacher, pkg, quote } = offer;
    // Inactive or archived learners, minors without a confirmed guardian, and
    // minors booking alone are refused (PRD §3, §5, §28).
    await this.students.assertCanBook(actor, learner.id);
    // The payer has a verified phone (PRD §28, AC-01); onboarding requires it too.
    const payer = await this.identity.findUser(actor.userId);
    if (!payer?.phoneVerifiedAt) {
      throw new InvalidStateError(
        'phone-not-verified',
        'Verify your mobile number in Settings before booking.',
      );
    }
    if (learner.userId === teacher.userId) {
      throw new InvalidInputError('cannot-book-yourself', 'You cannot book your own classes.');
    }
    const allowed = await this.settings.get('booking.allowedDurations');
    if (pkg.type !== 'TRIAL' && !allowed.includes(quote.durationMinutes)) {
      throw new InvalidInputError('duration-not-allowed', 'This class length is not offered.', {
        allowed,
      });
    }
    const timezone = body.timezone ?? (await this.identity.findUser(actor.userId))?.timezone;
    if (!timezone) {
      throw new InvalidInputError('timezone-required', 'Choose the time zone of the class times.');
    }

    const now = new Date();
    const leadHours = await this.settings.get('booking.minLeadHours');
    const notBefore = new Date(now.getTime() + leadHours * HOUR_MS);
    const plan = await this.plan(body, {
      type: pkg.type,
      sessionsPerWeek: pkg.sessionsPerWeek,
      count: quote.sessionCount,
      durationMinutes: quote.durationMinutes,
      timezone,
      teacherId: teacher.id,
      studentId: learner.id,
      notBefore,
      now,
    });
    await this.assertFree(teacher.id, learner.id, plan.starts, quote.durationMinutes);

    const coupon = body.couponCode
      ? await this.finance.quoteCoupon(body.couponCode, actor.userId, pkg.type, quote.subtotalMinor)
      : null;
    const discount = Math.min(coupon?.discountMinor ?? 0, quote.subtotalMinor);

    const ttlHours = await this.settings.get('booking.requestTtlHours');
    const first = plan.starts[0];
    if (!first) {
      throw new InvalidInputError('schedule-unavailable', 'No class times were chosen.');
    }
    const expiresAt = new Date(
      Math.min(now.getTime() + ttlHours * HOUR_MS, first.getTime() - ACCEPT_MIN_LEAD_MS),
    );
    if (expiresAt <= now) {
      throw new InvalidInputError('too-soon', 'The first class is too soon to request.');
    }

    try {
      const request = await this.prisma.$transaction(async (tx) => {
        const created = await this.repository.createRequest(tx, {
          studentId: learner.id,
          teacherId: teacher.id,
          requestedById: actor.userId,
          packageId: pkg.id,
          type: pkg.type,
          specialization: body.specialization,
          level: body.level ?? learner.currentLevel,
          durationMinutes: quote.durationMinutes,
          weeklySlots: plan.weeklySlots.map((slot) => ({ ...slot })) as Prisma.InputJsonValue,
          sessionStarts: pkg.type === 'MONTHLY' ? [] : plan.starts,
          timezone,
          startDate: dateOnly(plan.startDate),
          subtotalMinor: quote.subtotalMinor,
          discountMinor: discount,
          totalMinor: quote.subtotalMinor - discount,
          currency: teacher.currency,
          pricing: {
            basis: quote.basis,
            sessionCount: quote.sessionCount,
            durationMinutes: quote.durationMinutes,
            packageKey: pkg.key,
            packageName: pkg.name,
            sessionsPerWeek: pkg.sessionsPerWeek,
            rates: {
              hourlyMinor: teacher.hourlyRateMinor,
              monthlyMinor: teacher.monthlyRateMinor,
            },
            coupon: coupon ? { code: coupon.code, discountMinor: coupon.discountMinor } : null,
          },
          couponCode: coupon?.code ?? null,
          message: body.message ?? null,
          expiresAt,
        });
        await this.record(actor.userId, 'booking_request.created', created.id, tx, {
          teacherId: teacher.id,
          studentId: learner.id,
          packageKey: pkg.key,
          totalMinor: created.totalMinor,
        });
        await this.events.publish(tx, 'booking_request.created', {
          requestId: created.id,
          teacherId: teacher.id,
          studentId: learner.id,
          requestedById: actor.userId,
        });
        return created;
      });
      return this.view({ ...request, booking: null });
    } catch (error) {
      if (isUniqueViolation(error) || postgresCode(error) === '23505') {
        throw new ConflictError(
          'request-already-pending',
          'You already have a pending request with this Ustad for this learner.',
        );
      }
      throw error;
    }
  }

  async withdraw(actor: Actor, requestId: string): Promise<BookingRequestView> {
    const request = await this.load(requestId);
    const mine =
      request.requestedById === actor.userId ||
      (await this.students.canActFor(actor.userId, request.studentId));
    if (!mine) {
      throw requestNotFound();
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await this.repository.updateRequestIfStatus(tx, requestId, ['PENDING'], {
        status: 'WITHDRAWN',
        respondedAt: new Date(),
      });
      if (!changed) {
        throw notPending(request);
      }
      await this.record(actor.userId, 'booking_request.withdrawn', requestId, tx);
    });
    return this.view(await this.load(requestId));
  }

  async decline(actor: Actor, requestId: string, body: DeclineBody): Promise<BookingRequestView> {
    const request = await this.load(requestId);
    await this.parties.requireUstad(actor, request.teacherId);
    await this.prisma.$transaction(async (tx) => {
      const changed = await this.repository.updateRequestIfStatus(tx, requestId, ['PENDING'], {
        status: 'DECLINED',
        declineReason: body.reason,
        respondedAt: new Date(),
      });
      if (!changed) {
        throw notPending(request);
      }
      await this.record(actor.userId, 'booking_request.declined', requestId, tx, {
        reason: body.reason,
      });
      await this.events.publish(tx, 'booking_request.declined', {
        requestId,
        requestedById: request.requestedById,
        teacherId: request.teacherId,
        reason: body.reason,
      });
    });
    return this.view(await this.load(requestId));
  }

  /**
   * The Ustad accepts (ARCHITECTURE §5.4 step 2). In one transaction: the
   * booking, its first period with held sessions, the invoice, and the
   * agreement snapshot with the Ustad's acceptance.
   */
  async accept(
    actor: Actor,
    requestId: string,
    client: ClientMeta,
    /** The agreement version the Ustad read; acceptance fails if it changed since. */
    expectedVersion?: string,
  ): Promise<BookingRequestView> {
    const request = await this.load(requestId);
    const ustad = await this.parties.requireUstad(actor, request.teacherId);
    if (request.status !== 'PENDING') {
      throw notPending(request);
    }
    const now = new Date();
    if (request.expiresAt <= now) {
      throw new InvalidStateError('request-expired', 'This request has expired.');
    }
    const teacher = await this.teachers.getBookable(request.teacherId, false);
    const pkg = await this.catalog.findPackage(request.packageId);
    const snapshot = pricingSnapshotSchema.safeParse(request.pricing);
    if (!pkg || !snapshot.success) {
      throw new InvalidStateError('request-invalid', 'This request can no longer be accepted.');
    }
    const weeklySlots = parseWeeklySlots(request.weeklySlots);
    const starts = await this.acceptedStarts(request, weeklySlots, snapshot.data.sessionCount, now);
    const first = starts[0];
    const last = starts.at(-1);
    if (!first || !last) {
      throw new InvalidStateError('schedule-unavailable', 'No class times are left to book.');
    }
    const holdHours = await this.settings.get('booking.paymentHoldHours');
    const hold = holdUntil(now, holdHours, first);
    if (!hold) {
      throw new InvalidStateError(
        'too-close-to-start',
        'The first class is too close to leave time for payment.',
      );
    }

    const couponCode = await this.stillValidCoupon(request);
    const [learners, contacts, version, policy] = await Promise.all([
      this.students.findSummaries([request.studentId]),
      this.identity.findContacts([request.requestedById]),
      this.settings.get('legal.bookingAgreementVersion'),
      this.agreementTerms.currentPolicy(),
    ]);
    if (expectedVersion !== undefined && expectedVersion !== version) {
      throw new ConflictError(
        'agreement-version-changed',
        'The agreement changed since you read it. Review the new terms and accept again.',
        { version },
      );
    }
    const document = await this.agreementTerms.currentDocument(version);
    const learnerName = learners.get(request.studentId)?.fullName ?? 'Learner';
    const payerName = contacts.get(request.requestedById)?.fullName ?? 'Payer';
    const periodStartsOn = utcToZoned(first, request.timezone).date;
    const periodEndsOn = utcToZoned(last, request.timezone).date;

    await this.prisma.$transaction(async (tx) => {
      const changed = await this.repository.updateRequestIfStatus(tx, requestId, ['PENDING'], {
        status: 'ACCEPTED',
        respondedAt: now,
      });
      if (!changed) {
        throw notPending(request);
      }
      const booking = await this.repository.createBooking(tx, {
        requestId,
        studentId: request.studentId,
        teacherId: request.teacherId,
        payerId: request.requestedById,
        packageId: request.packageId,
        type: request.type,
        specialization: request.specialization,
        level: request.level,
        durationMinutes: request.durationMinutes,
        sessionsPerWeek: pkg.sessionsPerWeek,
        weeklySlots: request.weeklySlots as Prisma.InputJsonValue,
        timezone: request.timezone,
        startDate: dateOnly(periodStartsOn),
        holdExpiresAt: hold,
        autoRenew: request.type === 'MONTHLY',
      });
      const period = await this.repository.createPeriod(tx, {
        bookingId: booking.id,
        sequence: 1,
        startsOn: dateOnly(periodStartsOn),
        endsOn: dateOnly(periodEndsOn),
        sessionCount: starts.length,
        priceMinor: request.subtotalMinor,
        currency: request.currency,
      });
      await this.classes.createSessions(tx, {
        bookingId: booking.id,
        periodId: period.id,
        teacherId: request.teacherId,
        studentId: request.studentId,
        kind: sessionKind(request.type),
        durationMinutes: request.durationMinutes,
        startsAt: starts,
        holdExpiresAt: hold,
      });
      const invoice = await this.finance.createInvoice(tx, {
        payerId: request.requestedById,
        bookingId: booking.id,
        periodId: period.id,
        teacherId: request.teacherId,
        description: `${pkg.name} with ${teacher.displayName}`,
        subtotalMinor: request.subtotalMinor,
        currency: request.currency,
        couponCode,
        bookingType: request.type,
        dueAt: hold,
      });
      const terms = buildAgreementTerms({
        version,
        ustad: { teacherId: teacher.id, displayName: teacher.displayName },
        learner: { studentId: request.studentId, fullName: learnerName },
        payer: { userId: request.requestedById, fullName: payerName },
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
          currency: invoice.currency,
          subtotalMinor: invoice.subtotalMinor,
          discountMinor: invoice.discountMinor,
          totalMinor: invoice.totalMinor,
          couponCode,
        },
        validity: {
          firstSessionOn: periodStartsOn,
          periodEndsOn,
          autoRenew: request.type === 'MONTHLY',
        },
        payment: { dueBy: hold },
        policy,
        document,
      });
      const agreement = await this.repository.createAgreement(tx, {
        bookingId: booking.id,
        templateVersion: version,
        terms: terms as unknown as Prisma.InputJsonValue,
      });
      await this.repository.accept(tx, {
        agreementId: agreement.id,
        userId: ustad.userId,
        party: 'USTAD',
        version,
        ipAddress: client.ipAddress,
        userAgent: client.userAgent,
      });
      await this.record(actor.userId, 'booking_request.accepted', requestId, tx, {
        bookingId: booking.id,
        invoiceId: invoice.id,
        sessions: starts.length,
        couponDropped: request.couponCode !== null && couponCode === null,
      });
      await this.events.publish(tx, 'booking_request.accepted', {
        requestId,
        bookingId: booking.id,
        invoiceId: invoice.id,
        requestedById: request.requestedById,
        teacherId: request.teacherId,
      });
    });
    return this.view(await this.load(requestId));
  }

  private async load(requestId: string) {
    const request = await this.repository.findRequest(requestId);
    if (!request) {
      throw requestNotFound();
    }
    return request;
  }

  private async view(request: BookingRequest & { booking: { id: string } | null }) {
    const [view] = await this.views.requests([request]);
    if (!view) {
      throw requestNotFound();
    }
    return view;
  }

  /** Turns the request body into class start times for the first period. */
  async plan(
    body: CreateBookingBody,
    context: {
      type: BookingRequest['type'];
      sessionsPerWeek: number;
      count: number;
      durationMinutes: number;
      timezone: string;
      teacherId: string;
      studentId: string;
      notBefore: Date;
      now: Date;
    },
  ): Promise<{ starts: Date[]; weeklySlots: WeeklySlot[]; startDate: string }> {
    if (context.type === 'MONTHLY') {
      if (!body.startDate || !body.weeklySlots) {
        throw new InvalidInputError(
          'weekly-slots-required',
          'Choose a start date and the weekly class times.',
        );
      }
      const problem = checkWeeklySlots(
        body.weeklySlots,
        context.sessionsPerWeek,
        context.durationMinutes,
      );
      if (problem) {
        throw new InvalidInputError('invalid-weekly-slots', weeklySlotMessage(problem), {
          problem,
          sessionsPerWeek: context.sessionsPerWeek,
        });
      }
      if (body.startDate < utcToZoned(context.now, context.timezone).date) {
        throw new InvalidInputError('start-date-in-past', 'The start date has passed.');
      }
      const starts = await this.periodStarts(
        context.teacherId,
        context.studentId,
        body.weeklySlots,
        context.timezone,
        body.startDate,
        context.count,
        context.durationMinutes,
        context.notBefore,
      );
      return { starts, weeklySlots: body.weeklySlots, startDate: body.startDate };
    }

    const starts = [...(body.sessionStarts ?? [])].sort((a, b) => a.getTime() - b.getTime());
    if (starts.length !== context.count) {
      throw new InvalidInputError(
        'wrong-session-count',
        `Choose exactly ${context.count} class time(s).`,
        { expected: context.count },
      );
    }
    const latest = context.now.getTime() + MAX_AHEAD_DAYS * DAY_MS;
    for (const start of starts) {
      if (start < context.notBefore) {
        throw new InvalidInputError('too-soon', 'A class is too soon to request.', {
          earliest: context.notBefore.toISOString(),
        });
      }
      if (start.getTime() > latest) {
        throw new InvalidInputError(
          'too-far',
          `Classes can be requested up to ${MAX_AHEAD_DAYS} days ahead.`,
        );
      }
    }
    if (hasInternalOverlap(starts, context.durationMinutes)) {
      throw new InvalidInputError('sessions-overlap', 'The chosen class times overlap.');
    }
    const first = starts[0];
    const startDate = first ? utcToZoned(first, context.timezone).date : toIsoDate(context.now);
    return { starts, weeklySlots: [], startDate };
  }

  private async periodStarts(
    teacherId: string,
    studentId: string,
    weeklySlots: readonly WeeklySlot[],
    timezone: string,
    fromDate: string,
    count: number,
    durationMinutes: number,
    notBefore: Date,
  ): Promise<Date[]> {
    const from = zonedToUtc(fromDate, 0, timezone);
    // The Ustad's time off, holidays and the learner's own days off are skipped (PRD §8).
    const blocked = await this.scheduling.bookingBlockedRanges(
      teacherId,
      studentId,
      from,
      new Date(from.getTime() + (PERIOD_SEARCH_DAYS + 1) * DAY_MS),
    );
    const starts = generateStarts({
      slots: weeklySlots,
      timezone,
      fromDate,
      count,
      durationMinutes,
      notBefore,
      blocked,
      maxDays: PERIOD_SEARCH_DAYS,
    });
    if (starts.length < count) {
      throw new InvalidStateError(
        'schedule-unavailable',
        'The Ustad is not available often enough at these times to fill the period.',
        { found: starts.length, needed: count },
      );
    }
    return starts;
  }

  /** The times must be inside the Ustad's availability and free for both people. */
  private async assertFree(
    teacherId: string,
    studentId: string,
    starts: readonly Date[],
    durationMinutes: number,
  ): Promise<void> {
    const intervals = starts.map((start) => sessionInterval(start, durationMinutes));
    const first = intervals[0];
    const last = intervals.at(-1);
    if (!first || !last) {
      return;
    }
    if (!(await this.scheduling.coversAll(teacherId, intervals))) {
      throw new InvalidStateError(
        'outside-availability',
        'Some class times are outside the Ustad’s availability.',
      );
    }
    // Monthly learners' next-period times are held for them (PRD §8).
    const [teacherBusy, studentBusy, reserved] = await Promise.all([
      this.classes.busyIntervals({ teacherId }, first.start, last.end),
      this.classes.busyIntervals({ studentId }, first.start, last.end),
      this.scheduling.reservedIntervals({ teacherId, studentId }, first.start, last.end),
    ]);
    const clash = firstClash(intervals, [...teacherBusy, ...studentBusy, ...reserved]);
    if (clash) {
      throw new ConflictError('slot-unavailable', 'A chosen class time is already taken.', {
        startsAt: clash.start.toISOString(),
      });
    }
  }

  /** At acceptance: regenerate a monthly period from today; single classes must still be ahead. */
  async acceptedStarts(
    request: BookingRequest,
    weeklySlots: readonly WeeklySlot[],
    count: number,
    now: Date,
  ): Promise<Date[]> {
    const notBefore = new Date(now.getTime() + ACCEPT_MIN_LEAD_MS);
    if (request.type === 'MONTHLY') {
      const today = utcToZoned(now, request.timezone).date;
      const requested = toIsoDate(request.startDate);
      return this.periodStarts(
        request.teacherId,
        request.studentId,
        weeklySlots,
        request.timezone,
        requested > today ? requested : today,
        count,
        request.durationMinutes,
        notBefore,
      );
    }
    if (request.sessionStarts.some((start) => start < notBefore)) {
      throw new InvalidStateError(
        'session-start-passed',
        'A requested class time has passed or is too close. Decline and ask for new times.',
      );
    }
    return [...request.sessionStarts].sort((a, b) => a.getTime() - b.getTime());
  }

  /** A coupon that stopped being valid is dropped rather than blocking the Ustad. */
  private async stillValidCoupon(request: BookingRequest): Promise<string | null> {
    if (!request.couponCode) {
      return null;
    }
    try {
      const coupon = await this.finance.quoteCoupon(
        request.couponCode,
        request.requestedById,
        request.type,
        request.subtotalMinor,
      );
      return coupon.code;
    } catch (error) {
      if (error instanceof DomainError && error.kind === 'invalid_input') {
        return null;
      }
      throw error;
    }
  }

  private record(
    actorId: string | null,
    action: string,
    requestId: string,
    tx: Tx,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId,
        action,
        entityType: 'booking_request',
        entityId: requestId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }
}

function sessionKind(type: BookingRequest['type']): SessionKind {
  if (type === 'TRIAL') {
    return 'TRIAL';
  }
  return type === 'REVISION' ? 'REVISION' : 'REGULAR';
}

function notPending(request: BookingRequest): DomainError {
  return new InvalidStateError('request-not-pending', 'This request is no longer pending.', {
    status: request.status,
  });
}

function firstClash(intervals: readonly Interval[], busy: readonly Interval[]): Interval | null {
  return (
    intervals.find((interval) =>
      busy.some((taken) => interval.start < taken.end && taken.start < interval.end),
    ) ?? null
  );
}

function weeklySlotMessage(problem: string): string {
  switch (problem) {
    case 'wrong-count':
      return 'Choose one class time for each class of the week.';
    case 'duplicate-day':
      return 'Choose at most one class a day.';
    default:
      return 'A class must end before midnight.';
  }
}
