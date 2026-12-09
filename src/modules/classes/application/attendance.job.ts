import { ConfigService } from '@nestjs/config';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import {
  type AttendancePolicy,
  decide,
  type PresenceEvent,
  summarize,
} from '../domain/attendance.js';
import { lateNotices } from '../domain/live-class.js';
import { LIVE_STATUSES, MISSED_STATUSES, type PresenceRole } from '../domain/session-status.js';
import { SessionRepository } from '../infrastructure/session.repository.js';
import { AttendanceReconciler } from './attendance-reconciler.js';
import type { Env } from '../../../config/env.js';
import { presence, roomName } from './views.js';

const BATCH_SIZE = 100;
const EVERY_MS = 30_000;

/**
 * Decides attendance (PRD §12): no-shows at start + grace, the outcome after
 * the class. Each session is locked while it is decided, so webhooks and other
 * workers never race the decision.
 */
@Injectable()
export class AttendanceJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(AttendanceJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionRepository,
    private readonly settings: SettingsFacade,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly livekit: LiveKitService,
    private readonly jobs: JobRunner,
    private readonly reconciler: AttendanceReconciler,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('classes.attendance', EVERY_MS, () => this.run());
  }

  /** Finalizes due sessions. Returns how many were decided; used by tests. */
  async run(now: Date = new Date()): Promise<number> {
    const policy = await this.policy();
    if (this.config.get('ATTENDANCE_RECONCILE', { infer: true })) {
      await this.reconcileOpenRooms(now, policy);
    }
    await this.sendLateNotices(now, policy);
    const due = await this.prisma.classSession.findMany({
      where: {
        status: { in: [...LIVE_STATUSES] },
        finalizedAt: null,
        startsAt: { lte: new Date(now.getTime() - policy.graceMinutes * 60_000) },
      },
      orderBy: { startsAt: 'asc' },
      select: { id: true },
      take: BATCH_SIZE,
    });
    let decided = 0;
    for (const { id } of due) {
      try {
        if (await this.finalize(id, policy, now)) {
          decided += 1;
        }
      } catch (error) {
        this.logger.error({ err: error, sessionId: id }, 'Could not finalize attendance');
      }
    }
    await this.closeEndedNoShowRooms(now);
    return decided;
  }

  /**
   * Decides one session now, for example right after the Ustad ended it.
   * Returns false when it cannot be decided yet.
   */
  async finalizeNow(id: string, now: Date = new Date()): Promise<boolean> {
    return this.finalize(id, await this.policy(), now);
  }

  /**
   * Compares open rooms with LiveKit and the classroom heartbeats, so a lost
   * webhook never turns a present party into a no-show.
   */
  private async reconcileOpenRooms(now: Date, policy: AttendancePolicy): Promise<void> {
    const earlyJoinMinutes = await this.settings.get('classes.earlyJoinMinutes');
    const open = await this.prisma.classSession.findMany({
      where: {
        status: { in: [...LIVE_STATUSES] },
        finalizedAt: null,
        startsAt: { lte: new Date(now.getTime() + earlyJoinMinutes * 60_000) },
        endsAt: { gte: new Date(now.getTime() - policy.graceMinutes * 60_000) },
      },
      select: { id: true },
      take: BATCH_SIZE * 5,
    });
    for (const { id } of open) {
      try {
        await this.reconciler.reconcile(id, now);
      } catch (error) {
        this.logger.warn({ err: error, sessionId: id }, 'Could not reconcile attendance');
      }
    }
  }

  /**
   * Before the no-show deadline: tell the missing party the other is waiting,
   * and tell staff when an Ustad has not arrived (PRD §12). Each goes out once.
   */
  private async sendLateNotices(now: Date, policy: AttendancePolicy): Promise<void> {
    const nudgeMinutes = await this.settings.get('attendance.lateNudgeMinutes');
    const waiting = await this.prisma.classSession.findMany({
      where: {
        status: { in: ['SCHEDULED', 'WAITING_FOR_USTAD', 'WAITING_FOR_STUDENT'] },
        finalizedAt: null,
        startsAt: {
          lte: new Date(
            now.getTime() - Math.min(nudgeMinutes, policy.lateThresholdMinutes) * 60_000,
          ),
          gt: new Date(now.getTime() - policy.graceMinutes * 60_000),
        },
        OR: [{ lateNudgeSentAt: null }, { lateAlertSentAt: null }],
      },
      take: BATCH_SIZE,
    });
    if (waiting.length === 0) {
      return;
    }
    const events = await this.prisma.connectionEvent.findMany({
      where: { sessionId: { in: waiting.map((session) => session.id) }, role: { not: 'OBSERVER' } },
      select: { sessionId: true, role: true, type: true, occurredAt: true },
    });
    for (const session of waiting) {
      const own = events.filter((event) => event.sessionId === session.id);
      const here = presence(own);
      const joined = new Set<PresenceRole>(
        own
          .filter((event) => event.type === 'JOINED')
          .map((event) => (event.role === 'USTAD' ? 'USTAD' : 'STUDENT')),
      );
      const connected = new Set<PresenceRole>([
        ...(here.ustad ? (['USTAD'] as const) : []),
        ...(here.student ? (['STUDENT'] as const) : []),
      ]);
      const notices = lateNotices(
        {
          startsAt: session.startsAt,
          joined,
          connected,
          nudgeSent: session.lateNudgeSentAt !== null,
          alertSent: session.lateAlertSentAt !== null,
        },
        {
          nudgeMinutes,
          lateThresholdMinutes: policy.lateThresholdMinutes,
          graceMinutes: policy.graceMinutes,
        },
        now,
      );
      if (!notices.nudge && !notices.staffAlert) {
        continue;
      }
      const minutesLate = Math.floor((now.getTime() - session.startsAt.getTime()) / 60_000);
      const base = {
        sessionId: session.id,
        teacherId: session.teacherId,
        studentId: session.studentId,
        minutesLate,
      };
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.classSession.updateMany({
          where: {
            id: session.id,
            finalizedAt: null,
            ...(notices.nudge ? { lateNudgeSentAt: null } : {}),
            ...(notices.staffAlert ? { lateAlertSentAt: null } : {}),
          },
          data: {
            ...(notices.nudge ? { lateNudgeSentAt: now } : {}),
            ...(notices.staffAlert ? { lateAlertSentAt: now } : {}),
          },
        });
        if (count === 0) {
          return;
        }
        if (notices.nudge) {
          await this.events.publish(tx, 'session.party_late', {
            ...base,
            absent: notices.nudge,
            audience: 'party',
          });
        }
        if (notices.staffAlert) {
          await this.events.publish(tx, 'session.party_late', {
            ...base,
            absent: 'USTAD',
            audience: 'staff',
          });
        }
      });
    }
  }

  /**
   * Rooms of sessions decided early (no-shows at start + grace) are closed
   * once the scheduled end passes, so a waiting party is not left in an open room.
   */
  private async closeEndedNoShowRooms(now: Date): Promise<void> {
    const ended = await this.prisma.classSession.findMany({
      where: {
        status: { in: [...MISSED_STATUSES] },
        endsAt: { gt: new Date(now.getTime() - 2 * EVERY_MS - 60_000), lte: now },
      },
      select: { id: true, finalizedAt: true, endsAt: true },
      take: BATCH_SIZE,
    });
    for (const session of ended) {
      if (session.finalizedAt && session.finalizedAt < session.endsAt) {
        await this.livekit.closeRoom(roomName(session.id));
      }
    }
  }

  private async policy(): Promise<AttendancePolicy> {
    const [graceMinutes, lateThresholdMinutes, minEligiblePercent] = await Promise.all([
      this.settings.get('attendance.graceMinutes'),
      this.settings.get('attendance.lateThresholdMinutes'),
      this.settings.get('attendance.minEligiblePercent'),
    ]);
    return { graceMinutes, lateThresholdMinutes, minEligiblePercent };
  }

  private async finalize(id: string, policy: AttendancePolicy, now: Date): Promise<boolean> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const session = await this.sessions.lock(id, tx);
      if (!session || session.finalizedAt || !LIVE_STATUSES.includes(session.status)) {
        return null;
      }
      const rows = await tx.connectionEvent.findMany({
        where: { sessionId: id, role: { not: 'OBSERVER' } },
        orderBy: { occurredAt: 'asc' },
      });
      const presenceEvents: PresenceEvent[] = rows.map((row) => ({
        role: row.role === 'USTAD' ? 'USTAD' : 'STUDENT',
        type: row.type,
        at: row.occurredAt,
      }));
      const summary = summarize(session, presenceEvents, policy, now);
      const decision = decide(session, summary, policy, now, session.endRequestedAt);
      if (!decision.final) {
        return null;
      }
      const updated = await this.sessions.updateIfStatus(
        id,
        [session.status],
        {
          status: decision.status,
          finalizedAt: now,
          teacherJoinedAt: summary.ustad.firstJoinedAt,
          studentJoinedAt: summary.student.firstJoinedAt,
          teacherLateSeconds: summary.ustad.lateSeconds,
          studentLateSeconds: summary.student.lateSeconds,
          overlapSeconds: summary.overlapSeconds,
          interruptions: summary.interruptions,
          startedAt: session.startedAt ?? summary.startedAt,
          endedAt: summary.startedAt ? (session.endRequestedAt ?? summary.lastConnectedAt) : null,
          endReason: decision.reason,
        },
        tx,
      );
      if (!updated) {
        return null;
      }
      await tx.monitoringLog.updateMany({
        where: { sessionId: id, endedAt: null },
        data: { endedAt: now },
      });
      const base = {
        sessionId: id,
        bookingId: session.bookingId,
        teacherId: session.teacherId,
        studentId: session.studentId,
      };
      if (decision.status === 'COMPLETED') {
        await this.events.publish(tx, 'session.completed', { ...base, periodId: session.periodId });
      } else {
        await this.events.publish(tx, 'session.missed', { ...base, status: decision.status });
      }
      await this.audit.record(
        {
          actorId: null,
          action: 'class.finalized',
          entityType: 'class_session',
          entityId: id,
          metadata: {
            status: decision.status,
            overlapSeconds: summary.overlapSeconds,
            interruptions: summary.interruptions,
            teacherLateSeconds: summary.ustad.lateSeconds,
            studentLateSeconds: summary.student.lateSeconds,
          },
        },
        tx,
      );
      return { status: decision.status, session };
    });
    if (!outcome) {
      return false;
    }
    // After the class, close the room. A no-show decided at start + grace
    // leaves the room to empty on its own: the waiting party sees the status.
    if (now >= outcome.session.endsAt) {
      await this.livekit.closeRoom(roomName(id));
    }
    return true;
  }
}
