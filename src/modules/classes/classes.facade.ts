import { Injectable } from '@nestjs/common';
import { ConflictError, InvalidInputError } from '../../common/errors/domain-error.js';
import type { Interval } from '../../common/time/zoned.js';
import type { ClassSession, SessionKind, SessionStatus } from '../../generated/prisma/client.js';
import { EventBus } from '../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../infrastructure/prisma/prisma.service.js';
import { FREED_STATUSES, LIVE_STATUSES, MISSED_STATUSES } from './domain/session-status.js';
import { conflictingParty, isSlotConflict } from './infrastructure/slot-conflict.js';

export interface SessionSummary {
  readonly id: string;
  readonly bookingId: string;
  readonly periodId: string | null;
  readonly teacherId: string;
  readonly studentId: string;
  readonly kind: SessionKind;
  readonly status: SessionStatus;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly durationMinutes: number;
  readonly replacesSessionId: string | null;
}

export interface CreateSessionsInput {
  readonly bookingId: string;
  readonly periodId: string | null;
  readonly teacherId: string;
  readonly studentId: string;
  readonly kind: SessionKind;
  readonly durationMinutes: number;
  /** Start instants (UTC). Each session ends `durationMinutes` later. */
  readonly startsAt: readonly Date[];
  /** Set for TENTATIVE (held) sessions; null creates them SCHEDULED. */
  readonly holdExpiresAt: Date | null;
}

export interface BookingSessionStats {
  readonly tentative: number;
  /** SCHEDULED and later live states, not yet finished. */
  readonly upcoming: number;
  readonly completed: number;
  /** No-shows, interruptions and sessions under review. */
  readonly missed: number;
  readonly cancelled: number;
  readonly nextStartsAt: Date | null;
}

/**
 * The classes module's API. It owns class sessions; booking creates and
 * cancels them through here. The database exclusion constraints reject
 * overlapping sessions for an Ustad or a student (AC-10).
 */
@Injectable()
export class ClassesFacade {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
  ) {}

  /**
   * Inserts sessions in the caller's transaction. Throws
   * ConflictError('slot-unavailable', { startsAt }) when any overlaps an
   * existing session of the Ustad or the student. Returns the new IDs in order.
   */
  async createSessions(tx: Tx, input: CreateSessionsInput): Promise<string[]> {
    if (!Number.isInteger(input.durationMinutes) || input.durationMinutes <= 0) {
      throw new InvalidInputError('invalid-duration', 'A class must last at least one minute.');
    }
    const status: SessionStatus = input.holdExpiresAt ? 'TENTATIVE' : 'SCHEDULED';
    const ids: string[] = [];
    // One insert per session, so a conflict names the exact slot. A failed
    // insert aborts the caller's transaction, which is what callers want.
    for (const startsAt of input.startsAt) {
      try {
        const row = await tx.classSession.create({
          data: {
            bookingId: input.bookingId,
            periodId: input.periodId,
            teacherId: input.teacherId,
            studentId: input.studentId,
            kind: input.kind,
            status,
            startsAt,
            endsAt: new Date(startsAt.getTime() + input.durationMinutes * 60_000),
            durationMinutes: input.durationMinutes,
            holdExpiresAt: input.holdExpiresAt,
          },
          select: { id: true },
        });
        ids.push(row.id);
      } catch (error) {
        if (isSlotConflict(error)) {
          throw slotUnavailable(startsAt, error);
        }
        throw error;
      }
    }
    return ids;
  }

  /** The period's TENTATIVE sessions become SCHEDULED; holds are cleared. Returns the count. */
  async confirmPeriod(tx: Tx, periodId: string): Promise<number> {
    const result = await tx.classSession.updateMany({
      where: { periodId, status: 'TENTATIVE' },
      data: { status: 'SCHEDULED', holdExpiresAt: null },
    });
    return result.count;
  }

  /**
   * The period's TENTATIVE sessions that started before `before` become
   * CANCELLED: a payment verified after a class's time cannot buy it. The
   * booking credits the payer; no session.cancelled event (the class was
   * never confirmed).
   */
  async cancelLapsedTentative(
    tx: Tx,
    periodId: string,
    before: Date,
    reason: string,
  ): Promise<number> {
    const result = await tx.classSession.updateMany({
      where: { periodId, status: 'TENTATIVE', startsAt: { lt: before } },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: reason,
        holdExpiresAt: null,
      },
    });
    return result.count;
  }

  /** The booking's TENTATIVE sessions become CANCELLED (unpaid hold expired). */
  async releaseTentative(tx: Tx, bookingId: string, reason: string): Promise<number> {
    const result = await tx.classSession.updateMany({
      where: { bookingId, status: 'TENTATIVE' },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: reason,
        holdExpiresAt: null,
      },
    });
    return result.count;
  }

  /**
   * The booking's TENTATIVE and SCHEDULED sessions starting at or after
   * `from` (default now) become CANCELLED. Emits session.cancelled for each.
   */
  async cancelFutureSessions(
    tx: Tx,
    bookingId: string,
    input: { reason: string; actorId: string | null; from?: Date },
  ): Promise<number> {
    const cancelled = await tx.classSession.updateManyAndReturn({
      where: {
        bookingId,
        status: { in: ['TENTATIVE', 'SCHEDULED'] },
        startsAt: { gte: input.from ?? new Date() },
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledById: input.actorId,
        cancelReason: input.reason,
        holdExpiresAt: null,
      },
    });
    for (const session of cancelled) {
      await this.events.publish(tx, 'session.cancelled', {
        sessionId: session.id,
        bookingId: session.bookingId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        reason: input.reason,
      });
    }
    return cancelled.length;
  }

  /** Time taken by sessions (any status except CANCELLED and RESCHEDULED) overlapping [from, to). */
  async busyIntervals(
    filter: { teacherId?: string; studentId?: string },
    from: Date,
    to: Date,
  ): Promise<Interval[]> {
    const parties = [
      ...(filter.teacherId ? [{ teacherId: filter.teacherId }] : []),
      ...(filter.studentId ? [{ studentId: filter.studentId }] : []),
    ];
    if (parties.length === 0) {
      return [];
    }
    const rows = await this.prisma.classSession.findMany({
      where: {
        OR: parties,
        status: { notIn: [...FREED_STATUSES] },
        startsAt: { lt: to },
        endsAt: { gt: from },
      },
      select: { startsAt: true, endsAt: true },
      orderBy: { startsAt: 'asc' },
    });
    return rows.map((row) => ({ start: row.startsAt, end: row.endsAt }));
  }

  async getSession(sessionId: string, tx?: Tx): Promise<SessionSummary | null> {
    const session = await (tx ?? this.prisma).classSession.findUnique({ where: { id: sessionId } });
    return session ? toSummary(session) : null;
  }

  async bookingSessionStats(bookingId: string, tx?: Tx): Promise<BookingSessionStats> {
    const db = tx ?? this.prisma;
    const [groups, next] = await Promise.all([
      db.classSession.groupBy({ by: ['status'], where: { bookingId }, _count: { _all: true } }),
      db.classSession.findFirst({
        where: { bookingId, status: { in: [...LIVE_STATUSES] }, endsAt: { gt: new Date() } },
        orderBy: { startsAt: 'asc' },
        select: { startsAt: true },
      }),
    ]);
    const count = (statuses: readonly SessionStatus[]) =>
      groups
        .filter((group) => statuses.includes(group.status))
        .reduce((sum, group) => sum + group._count._all, 0);
    return {
      tentative: count(['TENTATIVE']),
      upcoming: count(LIVE_STATUSES),
      completed: count(['COMPLETED']),
      missed: count(MISSED_STATUSES),
      cancelled: count(['CANCELLED']),
      nextStartsAt: next?.startsAt ?? null,
    };
  }

  /** Sessions in the given statuses starting in [from, to); for reminders. */
  async sessionsStartingBetween(
    from: Date,
    to: Date,
    statuses: readonly SessionStatus[],
  ): Promise<SessionSummary[]> {
    const rows = await this.prisma.classSession.findMany({
      where: { startsAt: { gte: from, lt: to }, status: { in: [...statuses] } },
      orderBy: { startsAt: 'asc' },
      take: 1000,
    });
    return rows.map(toSummary);
  }

  /**
   * Each learner's next class with the Ustad: the earliest scheduled or live
   * session that has not ended. Held (tentative) classes do not count.
   */
  async nextSessionsWith(
    teacherId: string,
    studentIds: readonly string[],
    now: Date = new Date(),
  ): Promise<ReadonlyMap<string, SessionSummary>> {
    if (studentIds.length === 0) {
      return new Map();
    }
    const rows = await this.prisma.classSession.findMany({
      where: {
        teacherId,
        studentId: { in: [...studentIds] },
        endsAt: { gt: now },
        status: { in: ['SCHEDULED', 'WAITING_FOR_USTAD', 'WAITING_FOR_STUDENT', 'IN_PROGRESS'] },
      },
      orderBy: { startsAt: 'asc' },
    });
    const next = new Map<string, SessionSummary>();
    for (const row of rows) {
      if (!next.has(row.studentId)) {
        next.set(row.studentId, toSummary(row));
      }
    }
    return next;
  }

  /**
   * True when the Ustad teaches the learner now (a class not cancelled that
   * starts at or after `since`, including every future class), or taught
   * them recently. Limits an Ustad's view of former learners (PRD §28).
   */
  async hasSessionWithSince(teacherId: string, studentId: string, since: Date): Promise<boolean> {
    const count = await this.prisma.classSession.count({
      where: {
        teacherId,
        studentId,
        status: { notIn: ['CANCELLED', 'RESCHEDULED', 'TENTATIVE'] },
        startsAt: { gte: since },
      },
    });
    return count > 0;
  }

  /** True when the Ustad has, or had, a non-cancelled session with the learner. */
  async hasSessionWith(teacherId: string, studentId: string): Promise<boolean> {
    const count = await this.prisma.classSession.count({
      where: { teacherId, studentId, status: { not: 'CANCELLED' } },
    });
    return count > 0;
  }

  /** Completed sessions in a period, for earnings and renewal. */
  countCompletedInPeriod(periodId: string, tx?: Tx): Promise<number> {
    return (tx ?? this.prisma).classSession.count({ where: { periodId, status: 'COMPLETED' } });
  }

  /**
   * A learner's finished classes (completed, missed, interrupted, under
   * review), oldest first: per-learner attendance and milestones (PRD §15).
   */
  async learnerFinishedSessions(
    studentId: string,
  ): Promise<{ id: string; status: SessionStatus; startsAt: Date }[]> {
    return this.prisma.classSession.findMany({
      where: { studentId, status: { in: ['COMPLETED', ...MISSED_STATUSES] } },
      select: { id: true, status: true, startsAt: true },
      orderBy: { startsAt: 'asc' },
      take: 5000,
    });
  }

  /** The learner's next scheduled or live class with any Ustad. */
  async nextSessionFor(studentId: string, now: Date = new Date()): Promise<SessionSummary | null> {
    const row = await this.prisma.classSession.findFirst({
      where: { studentId, endsAt: { gt: now }, status: { in: [...LIVE_STATUSES] } },
      orderBy: { startsAt: 'asc' },
    });
    return row ? toSummary(row) : null;
  }

  /**
   * Held and scheduled (not yet started) sessions overlapping [from, to),
   * optionally for one Ustad, learner or booking; for time-off, holiday and
   * schedule-change checks (PRD §8).
   */
  async upcomingSessionsBetween(
    filter: { teacherId?: string; studentId?: string; bookingId?: string },
    from: Date,
    to: Date,
    options: { limit?: number; tx?: Tx } = {},
  ): Promise<SessionSummary[]> {
    const rows = await (options.tx ?? this.prisma).classSession.findMany({
      where: {
        ...(filter.teacherId ? { teacherId: filter.teacherId } : {}),
        ...(filter.studentId ? { studentId: filter.studentId } : {}),
        ...(filter.bookingId ? { bookingId: filter.bookingId } : {}),
        status: { in: ['TENTATIVE', 'SCHEDULED'] },
        startsAt: { lt: to },
        endsAt: { gt: from },
      },
      orderBy: { startsAt: 'asc' },
      take: options.limit ?? 2000,
    });
    return rows.map(toSummary);
  }

  /**
   * Moves sessions to new start times in the caller's transaction (PRD §8
   * schedule change). Each old session becomes RESCHEDULED and a linked
   * session with the same status, period and hold takes the new time. All
   * old slots are freed before any new one is taken, so moves may reuse each
   * other's old times. Throws ConflictError('slot-unavailable') on a clash.
   * Returns the new session IDs in input order.
   */
  async moveSessions(
    tx: Tx,
    moves: readonly { sessionId: string; startsAt: Date }[],
  ): Promise<string[]> {
    const ids = moves.map((move) => move.sessionId);
    const rows = await tx.classSession.findMany({ where: { id: { in: ids } } });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const olds = moves.map((move) => {
      const old = byId.get(move.sessionId);
      if (!old || (old.status !== 'SCHEDULED' && old.status !== 'TENTATIVE')) {
        throw new ConflictError(
          'class-changed',
          'A class changed meanwhile. Reload and try again.',
        );
      }
      return old;
    });
    const freed = await tx.classSession.updateMany({
      where: { id: { in: ids }, status: { in: ['SCHEDULED', 'TENTATIVE'] } },
      data: { status: 'RESCHEDULED' },
    });
    if (freed.count !== ids.length) {
      throw new ConflictError('class-changed', 'A class changed meanwhile. Reload and try again.');
    }
    const created: string[] = [];
    for (const [index, move] of moves.entries()) {
      const old = olds[index];
      if (!old) {
        continue;
      }
      try {
        const row = await tx.classSession.create({
          data: {
            bookingId: old.bookingId,
            periodId: old.periodId,
            teacherId: old.teacherId,
            studentId: old.studentId,
            kind: old.kind,
            status: old.status,
            startsAt: move.startsAt,
            endsAt: new Date(move.startsAt.getTime() + old.durationMinutes * 60_000),
            durationMinutes: old.durationMinutes,
            holdExpiresAt: old.holdExpiresAt,
            replacesSessionId: old.id,
          },
          select: { id: true },
        });
        created.push(row.id);
      } catch (error) {
        if (isSlotConflict(error)) {
          throw slotUnavailable(move.startsAt, error);
        }
        throw error;
      }
    }
    return created;
  }
}

export function toSummary(session: ClassSession): SessionSummary {
  return {
    id: session.id,
    bookingId: session.bookingId,
    periodId: session.periodId,
    teacherId: session.teacherId,
    studentId: session.studentId,
    kind: session.kind,
    status: session.status,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    durationMinutes: session.durationMinutes,
    replacesSessionId: session.replacesSessionId,
  };
}

export function slotUnavailable(startsAt: Date, error?: unknown): ConflictError {
  const party = error === undefined ? null : conflictingParty(error);
  return new ConflictError(
    'slot-unavailable',
    party === 'student'
      ? 'The learner already has a class at this time.'
      : 'This time is no longer free.',
    { startsAt: startsAt.toISOString(), ...(party ? { party } : {}) },
  );
}
