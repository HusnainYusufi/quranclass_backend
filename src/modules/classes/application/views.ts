import type {
  ClassSession,
  ConnectionEvent,
  MonitoringLog,
  RescheduleRequest,
} from '../../../generated/prisma/client.js';
import type { StudentSummary } from '../../students/index.js';
import type { TeacherSummary } from '../../teachers/index.js';
import type {
  AdminSessionView,
  AttendanceView,
  ClassRole,
  MonitoringLogView,
  RescheduleView,
  SessionView,
} from '../classes.contracts.js';
import { joinBlock, joinWindow } from '../domain/join-window.js';
import {
  type DisputeReason,
  disputeBlock,
  disputeDeadline,
  type EarlyEndReason,
} from '../domain/live-class.js';
import { rescheduleMode } from '../domain/reschedule-policy.js';

export const roomName = (sessionId: string): string => `session-${sessionId}`;

const ROOM_PATTERN = /^session-([0-9a-f-]{36})$/;

export function sessionIdFromRoom(room: string | undefined): string | null {
  return room ? (ROOM_PATTERN.exec(room)?.[1] ?? null) : null;
}

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toAttendance(session: ClassSession): AttendanceView {
  return {
    teacherJoinedAt: iso(session.teacherJoinedAt),
    studentJoinedAt: iso(session.studentJoinedAt),
    teacherLateSeconds: session.teacherLateSeconds,
    studentLateSeconds: session.studentLateSeconds,
    overlapSeconds: session.overlapSeconds,
    interruptions: session.interruptions,
    startedAt: iso(session.startedAt),
    endedAt: iso(session.endedAt),
    endReason: session.endReason,
    finalizedAt: iso(session.finalizedAt),
  };
}

export const teacherParty = (teacher: TeacherSummary | undefined, id: string) => ({
  id,
  displayName: teacher?.displayName ?? 'Ustad',
  photoUrl: teacher?.photoUrl ?? null,
});

export const studentParty = (student: StudentSummary | undefined, id: string) => ({
  id,
  fullName: student?.fullName ?? 'Student',
});

export function toReschedule(
  request: RescheduleRequest,
  session: Pick<ClassSession, 'status'>,
  actorUserId: string,
): RescheduleView {
  return {
    id: request.id,
    sessionId: request.sessionId,
    proposedStartsAt: request.proposedStartsAt.toISOString(),
    reason: request.reason,
    status: request.status,
    requestedByMe: request.requestedById === actorUserId,
    mode: rescheduleMode(session.status) === 'replacement' ? 'replacement' : 'move',
    newSessionId: request.newSessionId,
    respondedAt: iso(request.respondedAt),
    createdAt: request.createdAt.toISOString(),
  };
}

export interface SessionViewContext {
  readonly role: ClassRole;
  readonly teacher: TeacherSummary | undefined;
  readonly student: StudentSummary | undefined;
  readonly earlyJoinMinutes: number;
  readonly now: Date;
  readonly actorUserId: string;
  readonly pendingReschedule: RescheduleRequest | null;
  readonly observerPresent: boolean | null;
  /** classes.disputeWindowHours */
  readonly disputeWindowHours: number;
}

function earlyEndOf(session: ClassSession): SessionView['earlyEnd'] {
  if (!session.endRequestedAt || !session.earlyEndReason) {
    return null;
  }
  return {
    at: session.endRequestedAt.toISOString(),
    reason: session.earlyEndReason as EarlyEndReason,
    note: session.earlyEndNote,
  };
}

export function toSessionView(session: ClassSession, context: SessionViewContext): SessionView {
  const window = joinWindow(session, context.earlyJoinMinutes);
  return {
    id: session.id,
    bookingId: session.bookingId,
    kind: session.kind,
    status: session.status,
    startsAt: session.startsAt.toISOString(),
    endsAt: session.endsAt.toISOString(),
    durationMinutes: session.durationMinutes,
    role: context.role,
    teacher: teacherParty(context.teacher, session.teacherId),
    student: studentParty(context.student, session.studentId),
    teacherTimezone: context.teacher?.timezone ?? null,
    assessmentStatus: session.assessmentStatus,
    joinOpensAt: window.opensAt.toISOString(),
    joinClosesAt: window.closesAt.toISOString(),
    canJoin: joinBlock(session, context.earlyJoinMinutes, context.now) === null,
    replacesSessionId: session.replacesSessionId,
    attendance: session.finalizedAt ? toAttendance(session) : null,
    cancelReason: session.cancelReason,
    pendingReschedule: context.pendingReschedule
      ? toReschedule(context.pendingReschedule, session, context.actorUserId)
      : null,
    monitoringNotice: true,
    observerPresent: context.observerPresent,
    earlyEnd: earlyEndOf(session),
    dispute:
      session.disputedAt && session.disputeReason && session.disputedStatus
        ? {
            disputedAt: session.disputedAt.toISOString(),
            reason: session.disputeReason as DisputeReason,
            previousStatus: session.disputedStatus,
            byMe: session.disputedById === context.actorUserId,
          }
        : null,
    disputeUntil:
      session.finalizedAt && disputeBlock(session, context.disputeWindowHours, context.now) === null
        ? disputeDeadline(session.finalizedAt, context.disputeWindowHours).toISOString()
        : null,
  };
}

export function toAdminSession(
  session: ClassSession,
  teacher: TeacherSummary | undefined,
  student: StudentSummary | undefined,
): AdminSessionView {
  return {
    id: session.id,
    bookingId: session.bookingId,
    periodId: session.periodId,
    kind: session.kind,
    status: session.status,
    startsAt: session.startsAt.toISOString(),
    endsAt: session.endsAt.toISOString(),
    durationMinutes: session.durationMinutes,
    teacher: teacherParty(teacher, session.teacherId),
    student: studentParty(student, session.studentId),
    teacherTimezone: teacher?.timezone ?? null,
    assessmentStatus: session.assessmentStatus,
    replacesSessionId: session.replacesSessionId,
    attendance: toAttendance(session),
    cancelReason: session.cancelReason,
    cancelledAt: iso(session.cancelledAt),
    earlyEnd: earlyEndOf(session),
    dispute:
      session.disputedAt && session.disputedById && session.disputeReason && session.disputedStatus
        ? {
            disputedAt: session.disputedAt.toISOString(),
            disputedById: session.disputedById,
            reason: session.disputeReason as DisputeReason,
            details: session.disputeDetails ?? '',
            previousStatus: session.disputedStatus,
            ticketId: session.disputeTicketId,
          }
        : null,
    createdAt: session.createdAt.toISOString(),
  };
}

export function toMonitoringLog(
  log: MonitoringLog,
  moderatorName: string | null = null,
): MonitoringLogView {
  return {
    id: log.id,
    sessionId: log.sessionId,
    moderatorId: log.moderatorId,
    moderatorName,
    reason: log.reason,
    notes: log.notes,
    startedAt: log.startedAt.toISOString(),
    endedAt: iso(log.endedAt),
    terminated: log.terminated,
    escalatedAt: iso(log.escalatedAt),
    escalationTicketId: log.escalationTicketId,
    evaluationScore: log.evaluationScore,
  };
}

/** ACTIVE while the observation is open; TERMINATED when the moderator ended the class. */
export function monitoringStatus(log: MonitoringLog): 'ACTIVE' | 'ENDED' | 'TERMINATED' {
  if (log.terminated) {
    return 'TERMINATED';
  }
  return log.endedAt ? 'ENDED' : 'ACTIVE';
}

export function toConnectionEvent(event: ConnectionEvent) {
  return {
    id: event.id,
    userId: event.userId,
    role: event.role,
    type: event.type,
    occurredAt: event.occurredAt.toISOString(),
  };
}

/** Participants connected now, from join and leave counts. Observers are counted apart. */
export function presence(
  events: readonly Pick<ConnectionEvent, 'role' | 'type' | 'occurredAt'>[],
): {
  ustad: boolean;
  student: boolean;
  observers: number;
} {
  const open = { USTAD: 0, STUDENT: 0, OBSERVER: 0 };
  const ordered = events.toSorted(
    (a, b) =>
      a.occurredAt.getTime() - b.occurredAt.getTime() ||
      (a.type === b.type ? 0 : a.type === 'JOINED' ? -1 : 1),
  );
  for (const event of ordered) {
    const key = event.role === 'GUARDIAN' ? 'STUDENT' : event.role;
    open[key] = event.type === 'JOINED' ? open[key] + 1 : Math.max(0, open[key] - 1);
  }
  return { ustad: open.USTAD > 0, student: open.STUDENT > 0, observers: open.OBSERVER };
}
