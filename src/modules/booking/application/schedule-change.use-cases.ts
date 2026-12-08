import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { dateOnly, toIsoDate, utcToZoned, zonedToUtc } from '../../../common/time/zoned.js';
import type { Booking, Prisma, ScheduleChangeRequest } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { SchedulingFacade } from '../../scheduling/index.js';
import { SettingsFacade } from '../../settings/index.js';
import type {
  DeclineScheduleChangeBody,
  ProposeScheduleChangeBody,
  ScheduleChangeView,
} from '../schedule.contracts.js';
import {
  checkWeeklySlots,
  generateStarts,
  sessionInterval,
  type WeeklySlot,
} from '../domain/schedule.js';
import {
  changeCutoff,
  firstOverlap,
  pairMoves,
  type PlannedMove,
} from '../domain/schedule-change.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { AgreementTermsService } from './agreement-terms.service.js';
import { BookingParties, bookingNotFound, type PartyRole } from './parties.js';
import { BookingReservations } from './reservations.service.js';
import { parseWeeklySlots } from './views.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** How far ahead classes are looked for and new times are searched. */
const HORIZON_DAYS = 120;
/** An unanswered proposal lapses after this long at the latest. */
const ANSWER_HOURS = 48;
/** A proposal must leave the other party at least this long to answer. */
const MIN_ANSWER_MS = 2 * HOUR_MS;

type Side = 'USTAD' | 'LEARNER';

interface Plan {
  readonly moves: PlannedMove[];
}

const changeNotFound = () =>
  new NotFoundError('schedule-change-not-found', 'The schedule change does not exist.');

/**
 * Changing a recurring booking's weekly times from a date on (PRD §8): one
 * party proposes a new pattern, the other accepts; every later class moves
 * at once and renewals follow the new pattern. Classes inside the
 * reschedule notice keep their time.
 */
@Injectable()
export class ScheduleChangeUseCases implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
    private readonly classes: ClassesFacade,
    private readonly scheduling: SchedulingFacade,
    private readonly settings: SettingsFacade,
    private readonly agreementTerms: AgreementTermsService,
    private readonly reservations: BookingReservations,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
    private readonly jobs: JobRunner,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('booking.schedule-change-expiry', 60_000, () => this.expire());
  }

  async list(actor: Actor, bookingId: string): Promise<ScheduleChangeView[]> {
    const booking = await this.loadBooking(bookingId);
    const role = await this.parties.requireRole(actor, booking, bookingNotFound);
    const rows = await this.prisma.scheduleChangeRequest.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const ustadUserId = await this.ustadUserId(booking);
    return Promise.all(rows.map((row) => this.view(row, booking, role, actor, ustadUserId)));
  }

  async propose(
    actor: Actor,
    bookingId: string,
    body: ProposeScheduleChangeBody,
  ): Promise<ScheduleChangeView> {
    const booking = await this.loadBooking(bookingId);
    const role = await this.parties.requireRole(actor, booking, bookingNotFound);
    if (role === 'STAFF') {
      throw new ForbiddenError(
        'parties-only',
        'Only the learner side or the Ustad can propose this.',
      );
    }
    this.assertChangeable(booking);
    const problem = checkWeeklySlots(
      body.weeklySlots,
      booking.sessionsPerWeek,
      booking.durationMinutes,
    );
    if (problem) {
      throw new InvalidInputError(
        'invalid-weekly-slots',
        'Choose one time for each weekly class.',
        {
          problem,
          sessionsPerWeek: booking.sessionsPerWeek,
        },
      );
    }
    const now = new Date();
    if (body.effectiveFrom < utcToZoned(now, booking.timezone).date) {
      throw new InvalidInputError('start-date-in-past', 'The start date has passed.');
    }
    const plan = await this.plan(booking, body.weeklySlots, body.effectiveFrom, now);
    const earliest = Math.min(
      ...plan.moves.flatMap((move) => [move.from.getTime(), move.to.getTime()]),
    );
    const expiresAt = new Date(
      Math.min(now.getTime() + ANSWER_HOURS * HOUR_MS, earliest - HOUR_MS),
    );
    if (expiresAt.getTime() - now.getTime() < MIN_ANSWER_MS) {
      throw new InvalidInputError(
        'schedule-change-too-soon',
        'The first class to move is too soon. Choose a later start date.',
      );
    }
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.scheduleChangeRequest.create({
          data: {
            bookingId,
            requestedById: actor.userId,
            weeklySlots: body.weeklySlots.map((slot) => ({ ...slot })) as Prisma.InputJsonValue,
            effectiveFrom: dateOnly(body.effectiveFrom),
            reason: body.reason ?? null,
            expiresAt,
          },
        });
        await this.record(tx, actor.userId, 'booking.schedule_change_requested', bookingId, {
          changeId: row.id,
          classes: plan.moves.length,
          effectiveFrom: body.effectiveFrom,
        });
        await this.events.publish(tx, 'booking.schedule_change_requested', {
          changeId: row.id,
          bookingId,
          requestedById: actor.userId,
          payerId: booking.payerId,
          teacherId: booking.teacherId,
          studentId: booking.studentId,
        });
        return row;
      });
      return this.view(created, booking, role, actor, await this.ustadUserId(booking));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          'schedule-change-pending',
          'A schedule change for this booking is already waiting for an answer.',
        );
      }
      throw error;
    }
  }

  /** The other party accepts: the classes move and the weekly pattern changes, in one step. */
  async accept(actor: Actor, changeId: string): Promise<ScheduleChangeView> {
    const { change, booking, role } = await this.loadForCounterpart(actor, changeId);
    this.assertChangeable(booking);
    const now = new Date();
    if (change.expiresAt <= now) {
      throw new InvalidStateError('schedule-change-expired', 'This proposal has expired.');
    }
    const slots = parseWeeklySlots(change.weeklySlots);
    const effectiveFrom = toIsoDate(change.effectiveFrom);
    const plan = await this.plan(booking, slots, effectiveFrom, now);
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, booking.id);
      const claimed = await tx.scheduleChangeRequest.updateMany({
        where: { id: change.id, status: 'PENDING' },
        data: {
          status: 'ACCEPTED',
          respondedById: actor.userId,
          respondedAt: now,
          movedCount: plan.moves.length,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictError(
          'schedule-change-changed',
          'The proposal changed meanwhile. Reload and try again.',
        );
      }
      await this.classes.moveSessions(
        tx,
        plan.moves.map((move) => ({ sessionId: move.sessionId, startsAt: move.to })),
      );
      await tx.booking.update({
        where: { id: booking.id },
        data: { weeklySlots: slots.map((slot) => ({ ...slot })) as Prisma.InputJsonValue },
      });
      await this.reservations.refresh(tx, booking.id, now);
      const first = plan.moves[0]?.to ?? null;
      await this.record(tx, actor.userId, 'booking.schedule_changed', booking.id, {
        changeId: change.id,
        moved: plan.moves.length,
        effectiveFrom,
      });
      await this.events.publish(tx, 'booking.schedule_change_decided', {
        changeId: change.id,
        bookingId: booking.id,
        requestedById: change.requestedById,
        payerId: booking.payerId,
        teacherId: booking.teacherId,
        studentId: booking.studentId,
        accepted: true,
        movedCount: plan.moves.length,
        firstStartsAt: first?.toISOString() ?? null,
        reason: null,
      });
      return tx.scheduleChangeRequest.findUniqueOrThrow({ where: { id: change.id } });
    });
    const fresh = await this.loadBooking(booking.id);
    return this.view(updated, fresh, role, actor, await this.ustadUserId(fresh));
  }

  async decline(
    actor: Actor,
    changeId: string,
    body: DeclineScheduleChangeBody,
  ): Promise<ScheduleChangeView> {
    const { change, booking, role } = await this.loadForCounterpart(actor, changeId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.scheduleChangeRequest.updateMany({
        where: { id: change.id, status: 'PENDING' },
        data: {
          status: 'DECLINED',
          respondedById: actor.userId,
          respondedAt: new Date(),
          declineReason: body.reason,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictError(
          'schedule-change-changed',
          'The proposal changed meanwhile. Reload and try again.',
        );
      }
      await this.record(tx, actor.userId, 'booking.schedule_change_declined', booking.id, {
        changeId: change.id,
      });
      await this.events.publish(tx, 'booking.schedule_change_decided', {
        changeId: change.id,
        bookingId: booking.id,
        requestedById: change.requestedById,
        payerId: booking.payerId,
        teacherId: booking.teacherId,
        studentId: booking.studentId,
        accepted: false,
        movedCount: 0,
        firstStartsAt: null,
        reason: body.reason,
      });
      return tx.scheduleChangeRequest.findUniqueOrThrow({ where: { id: change.id } });
    });
    return this.view(updated, booking, role, actor, await this.ustadUserId(booking));
  }

  /** The proposer takes it back. */
  async withdraw(actor: Actor, changeId: string): Promise<ScheduleChangeView> {
    const change = await this.findChange(changeId);
    const booking = await this.loadBooking(change.bookingId);
    const role = await this.parties.requireRole(actor, booking, changeNotFound);
    if (change.requestedById !== actor.userId) {
      throw new ForbiddenError(
        'not-your-request',
        'Only the person who proposed it can withdraw it.',
      );
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.scheduleChangeRequest.updateMany({
        where: { id: change.id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', respondedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new InvalidStateError(
          'schedule-change-not-pending',
          'This proposal has already been answered.',
        );
      }
      await this.record(tx, actor.userId, 'booking.schedule_change_withdrawn', booking.id, {
        changeId: change.id,
      });
      return tx.scheduleChangeRequest.findUniqueOrThrow({ where: { id: change.id } });
    });
    return this.view(updated, booking, role, actor, await this.ustadUserId(booking));
  }

  /** Unanswered proposals past their time, or on bookings that ended, expire. */
  async expire(now: Date = new Date()): Promise<number> {
    const result = await this.prisma.scheduleChangeRequest.updateMany({
      where: {
        status: 'PENDING',
        OR: [{ expiresAt: { lte: now } }, { booking: { status: { not: 'CONFIRMED' } } }],
      },
      data: { status: 'EXPIRED', respondedAt: now },
    });
    return result.count;
  }

  /**
   * Which classes move where. Throws a domain error when the new pattern
   * does not fit: not enough free dates, outside availability, or clashing
   * with another class or a held next-period time.
   */
  private async plan(
    booking: Booking,
    slots: readonly WeeklySlot[],
    effectiveFrom: string,
    now: Date,
  ): Promise<Plan> {
    const [policy, minLeadHours] = await Promise.all([
      this.agreementTerms.forBooking(booking.id),
      this.settings.get('booking.minLeadHours'),
    ]);
    const cutoff = changeCutoff(effectiveFrom, booking.timezone, now, policy.rescheduleNoticeHours);
    const horizon = new Date(cutoff.getTime() + HORIZON_DAYS * DAY_MS);
    const affected = await this.classes.upcomingSessionsBetween(
      { bookingId: booking.id },
      cutoff,
      horizon,
    );
    const toMove = affected.filter((session) => session.startsAt >= cutoff);
    if (toMove.length === 0) {
      throw new InvalidStateError(
        'schedule-change-nothing-to-move',
        'There are no classes after this date that can still be moved.',
      );
    }
    const notBefore = new Date(Math.max(cutoff.getTime(), now.getTime() + minLeadHours * HOUR_MS));
    const fromDate = utcToZoned(notBefore, booking.timezone).date;
    const searchFrom = zonedToUtc(fromDate, 0, booking.timezone);
    const blocked = await this.scheduling.bookingBlockedRanges(
      booking.teacherId,
      booking.studentId,
      searchFrom,
      new Date(searchFrom.getTime() + (HORIZON_DAYS + 1) * DAY_MS),
    );
    const starts = generateStarts({
      slots,
      timezone: booking.timezone,
      fromDate,
      count: toMove.length,
      durationMinutes: booking.durationMinutes,
      notBefore,
      blocked,
      maxDays: HORIZON_DAYS,
    });
    const moves = pairMoves(
      toMove.map((session) => ({ id: session.id, startsAt: session.startsAt })),
      starts,
    );
    if (!moves) {
      throw new InvalidStateError(
        'schedule-unavailable',
        'The Ustad is not available often enough at these times.',
        { found: starts.length, needed: toMove.length },
      );
    }
    if (moves.length === 0) {
      throw new InvalidInputError('same-time', 'The classes are already at these times.');
    }
    const intervals = moves.map((move) => sessionInterval(move.to, booking.durationMinutes));
    if (!(await this.scheduling.coversAll(booking.teacherId, intervals))) {
      throw new InvalidStateError(
        'outside-availability',
        'Some new times are outside the Ustad’s availability.',
      );
    }
    const first = intervals[0];
    const last = intervals.at(-1);
    if (first && last) {
      const movingIds = new Set(toMove.map((session) => session.id));
      const [teacherSessions, studentSessions, reserved] = await Promise.all([
        this.classes.upcomingSessionsBetween(
          { teacherId: booking.teacherId },
          first.start,
          last.end,
        ),
        this.classes.upcomingSessionsBetween(
          { studentId: booking.studentId },
          first.start,
          last.end,
        ),
        this.scheduling.reservedIntervals(
          { teacherId: booking.teacherId, studentId: booking.studentId },
          first.start,
          last.end,
          booking.id,
        ),
      ]);
      const taken = [...teacherSessions, ...studentSessions]
        .filter((session) => !movingIds.has(session.id))
        .map((session) => ({ start: session.startsAt, end: session.endsAt }));
      const clash = firstOverlap(intervals, [...taken, ...reserved]);
      if (clash) {
        throw new ConflictError('slot-unavailable', 'A new class time is already taken.', {
          startsAt: clash.start.toISOString(),
        });
      }
    }
    return { moves };
  }

  private assertChangeable(booking: Booking): void {
    if (booking.type !== 'MONTHLY') {
      throw new InvalidStateError(
        'schedule-change-not-recurring',
        'Only monthly bookings have weekly times to change. Move single classes one by one.',
      );
    }
    if (booking.status !== 'CONFIRMED') {
      throw new InvalidStateError('booking-not-active', 'This booking is not active.', {
        status: booking.status,
      });
    }
  }

  private async view(
    row: ScheduleChangeRequest,
    booking: Booking,
    role: PartyRole,
    actor: Actor,
    ustadUserId: string | null,
  ): Promise<ScheduleChangeView> {
    const requestedBy: Side = row.requestedById === ustadUserId ? 'USTAD' : 'LEARNER';
    const mySide: Side | null = role === 'USTAD' ? 'USTAD' : role === 'STAFF' ? null : 'LEARNER';
    let preview: ScheduleChangeView['preview'] = null;
    if (row.status === 'PENDING') {
      try {
        const plan = await this.plan(
          booking,
          parseWeeklySlots(row.weeklySlots),
          toIsoDate(row.effectiveFrom),
          new Date(),
        );
        preview = {
          moves: plan.moves.map((move) => ({
            sessionId: move.sessionId,
            from: move.from.toISOString(),
            to: move.to.toISOString(),
          })),
          problem: null,
        };
      } catch (error) {
        if (!(error instanceof DomainError)) {
          throw error;
        }
        preview = { moves: [], problem: error.code };
      }
    }
    return {
      id: row.id,
      bookingId: row.bookingId,
      status: row.status,
      weeklySlots: parseWeeklySlots(row.weeklySlots),
      timezone: booking.timezone,
      effectiveFrom: toIsoDate(row.effectiveFrom),
      reason: row.reason,
      requestedBy,
      mine: row.requestedById === actor.userId,
      canRespond: row.status === 'PENDING' && mySide !== null && mySide !== requestedBy,
      movedCount: row.movedCount,
      declineReason: row.declineReason,
      respondedAt: row.respondedAt?.toISOString() ?? null,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      preview,
    };
  }

  private async loadForCounterpart(
    actor: Actor,
    changeId: string,
  ): Promise<{ change: ScheduleChangeRequest; booking: Booking; role: PartyRole }> {
    const change = await this.findChange(changeId);
    const booking = await this.loadBooking(change.bookingId);
    const role = await this.parties.requireRole(actor, booking, changeNotFound);
    if (change.status !== 'PENDING') {
      throw new InvalidStateError(
        'schedule-change-not-pending',
        'This proposal has already been answered.',
        { status: change.status },
      );
    }
    const ustadUserId = await this.ustadUserId(booking);
    const requesterSide: Side = change.requestedById === ustadUserId ? 'USTAD' : 'LEARNER';
    const mySide: Side | null = role === 'USTAD' ? 'USTAD' : role === 'STAFF' ? null : 'LEARNER';
    if (mySide === null || mySide === requesterSide) {
      throw new ForbiddenError('not-your-decision', 'The other party answers this proposal.');
    }
    return { change, booking, role };
  }

  private async ustadUserId(booking: Booking): Promise<string | null> {
    const teacher = await this.parties.teacherSummary(booking.teacherId);
    return teacher?.userId ?? null;
  }

  private async findChange(changeId: string): Promise<ScheduleChangeRequest> {
    const change = await this.prisma.scheduleChangeRequest.findUnique({ where: { id: changeId } });
    if (!change) {
      throw changeNotFound();
    }
    return change;
  }

  private async loadBooking(bookingId: string): Promise<Booking> {
    const booking = await this.repository.findBooking(bookingId);
    if (!booking) {
      throw bookingNotFound();
    }
    return booking;
  }

  private record(
    tx: Tx,
    actorId: string,
    action: string,
    bookingId: string,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId, action, entityType: 'booking', entityId: bookingId, metadata },
      tx,
    );
  }
}
