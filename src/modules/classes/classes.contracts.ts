import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import {
  ParticipantRole,
  RescheduleStatus,
  SessionAssessmentStatus,
  SessionKind,
  SessionStatus,
} from '../../generated/prisma/enums.js';

const id = z.uuid();
const dateTimeInput = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const instant = z.iso.datetime();
const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');
const MAX_CALENDAR_DAYS = 62;

/** How the caller takes part in a session. A parent joins a child's class as GUARDIAN. */
export const participantRoleSchema = z.enum(['USTAD', 'STUDENT', 'GUARDIAN']);
export type ClassRole = z.infer<typeof participantRoleSchema>;

const partySchema = {
  teacher: z.object({ id, displayName: z.string(), photoUrl: z.url().nullable() }),
  student: z.object({ id, fullName: z.string() }),
};

export const attendanceSchema = z.object({
  teacherJoinedAt: instant.nullable(),
  studentJoinedAt: instant.nullable(),
  teacherLateSeconds: z.int().nullable(),
  studentLateSeconds: z.int().nullable(),
  overlapSeconds: z.int().nullable(),
  interruptions: z.int(),
  startedAt: instant.nullable(),
  endedAt: instant.nullable(),
  endReason: z.string().nullable(),
  finalizedAt: instant.nullable(),
});
export type AttendanceView = z.infer<typeof attendanceSchema>;

export const rescheduleSchema = z.object({
  id,
  sessionId: id,
  proposedStartsAt: instant,
  reason: z.string().nullable(),
  status: z.enum(RescheduleStatus),
  /** True when the caller asked; the other party answers. */
  requestedByMe: z.boolean(),
  /** "move" for a confirmed future class, "replacement" for a missed one. */
  mode: z.enum(['move', 'replacement']),
  newSessionId: id.nullable(),
  respondedAt: instant.nullable(),
  createdAt: instant,
});
export type RescheduleView = z.infer<typeof rescheduleSchema>;

export const sessionSchema = z.object({
  id,
  bookingId: id,
  kind: z.enum(SessionKind),
  status: z.enum(SessionStatus),
  startsAt: instant,
  endsAt: instant,
  durationMinutes: z.int(),
  role: participantRoleSchema,
  ...partySchema,
  /** The Ustad's IANA time zone, e.g. Asia/Karachi; null only if their profile is gone. */
  teacherTimezone: z.string().nullable(),
  /** The Ustad's assessment of this class; REVIEWED once a supervisor left notes. */
  assessmentStatus: z.enum(SessionAssessmentStatus),
  joinOpensAt: instant,
  joinClosesAt: instant,
  canJoin: z.boolean(),
  replacesSessionId: id.nullable(),
  /** Set once attendance is final. */
  attendance: attendanceSchema.nullable(),
  cancelReason: z.string().nullable(),
  pendingReschedule: rescheduleSchema.nullable(),
  /** Classes may be observed by authorized moderators for safety and quality (PRD §11). */
  monitoringNotice: z.literal(true),
  /** Whether an observer is in the room; null unless moderation.showObserverPresence is on. */
  observerPresent: z.boolean().nullable(),
});
export type SessionView = z.infer<typeof sessionSchema>;

export const sessionListSchema = z.object({ items: z.array(sessionSchema) });

export const upcomingQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type UpcomingQuery = z.infer<typeof upcomingQuerySchema>;

export const calendarQuerySchema = z
  .object({ from: dateTimeInput, to: dateTimeInput })
  .refine((query) => query.to > query.from, { message: '`to` must be after `from`.', path: ['to'] })
  .refine((query) => query.to.getTime() - query.from.getTime() <= MAX_CALENDAR_DAYS * 86_400_000, {
    message: `The range can be at most ${MAX_CALENDAR_DAYS} days.`,
    path: ['to'],
  });
export type CalendarQuery = z.infer<typeof calendarQuerySchema>;

export const joinTokenSchema = z.object({
  /** LiveKit WebSocket URL. */
  url: z.string(),
  token: z.string(),
  room: z.string(),
  identity: z.string(),
  role: participantRoleSchema,
  expiresAt: instant,
  monitoringNotice: z.literal(true),
  showObserverPresence: z.boolean(),
});
export type JoinTokenView = z.infer<typeof joinTokenSchema>;

export const qualitySampleSchema = z.object({
  sampledAt: dateTimeInput,
  rttMs: z.int().min(0).max(60_000).optional(),
  jitterMs: z.int().min(0).max(60_000).optional(),
  /** Basis points: 250 = 2.5%. */
  packetLossBp: z.int().min(0).max(10_000).optional(),
  audioBitrateKbps: z.int().min(0).max(100_000).optional(),
  videoBitrateKbps: z.int().min(0).max(100_000).optional(),
  quality: z.enum(['excellent', 'good', 'poor', 'lost']).optional(),
  audioOnly: z.boolean().default(false),
});
export const qualityBatchSchema = z.object({
  samples: z.array(qualitySampleSchema).min(1).max(30),
});
export type QualityBatch = z.infer<typeof qualityBatchSchema>;
export const qualityAcceptedSchema = z.object({ accepted: z.int() });

export const proposeRescheduleSchema = z.object({
  proposedStartsAt: dateTimeInput,
  reason: z.string().trim().min(1).max(500).optional(),
});
export type ProposeRescheduleBody = z.infer<typeof proposeRescheduleSchema>;

export const reportSchema = z.object({
  category: z.enum([
    'CHILD_SAFETY',
    'TEACHER_COMPLAINT',
    'STUDENT_COMPLAINT',
    'TECHNICAL',
    'GENERAL',
  ]),
  details: z.string().trim().min(10).max(4000),
});
export type ReportBody = z.infer<typeof reportSchema>;
export const ticketRefSchema = z.object({ ticketId: id, number: z.string() });
export type TicketRef = z.infer<typeof ticketRefSchema>;

// Staff ---------------------------------------------------------------------

export const observeSchema = z.object({ reason: z.string().trim().min(10).max(1000) });
export const observerTokenSchema = z.object({
  url: z.string(),
  token: z.string(),
  room: z.string(),
  identity: z.string(),
  expiresAt: instant,
  monitoringLogId: id,
});
export type ObserverTokenView = z.infer<typeof observerTokenSchema>;

export const monitoringNotesSchema = z.object({ notes: z.string().trim().min(1).max(4000) });
export const terminateSchema = z.object({ reason: z.string().trim().min(10).max(1000) });
export const escalateSchema = z.object({ summary: z.string().trim().min(10).max(4000) });
export const resolveSchema = z.object({
  outcome: z.enum(['COMPLETED', 'CANCELLED']),
  reason: z.string().trim().min(3).max(1000),
});
export type ResolveBody = z.infer<typeof resolveSchema>;

export const monitoringLogSchema = z.object({
  id,
  sessionId: id,
  moderatorId: id,
  /** The moderator's display name; null if the account is gone. */
  moderatorName: z.string().nullable(),
  reason: z.string(),
  notes: z.string().nullable(),
  startedAt: instant,
  endedAt: instant.nullable(),
  terminated: z.boolean(),
  /** First safeguarding escalation from this observation, and its ticket. */
  escalatedAt: instant.nullable(),
  escalationTicketId: id.nullable(),
});
export type MonitoringLogView = z.infer<typeof monitoringLogSchema>;

export const liveBoardItemSchema = z.object({
  id,
  kind: z.enum(SessionKind),
  status: z.enum(SessionStatus),
  /** live: both in the room; waiting: one party in or the room is open; upcoming: starts within the hour; missed: no-show, interrupted or under review today. */
  bucket: z.enum(['live', 'waiting', 'upcoming', 'missed']),
  startsAt: instant,
  endsAt: instant,
  durationMinutes: z.int(),
  ...partySchema,
  connected: z.object({ ustad: z.boolean(), student: z.boolean() }),
  /** Seconds since both parties first met in the room. */
  liveSeconds: z.int().nullable(),
  activeObservers: z.int(),
  /**
   * Call quality over the last few minutes of classroom samples; the worst
   * participant decides. UNKNOWN when nobody reported recently.
   */
  quality: z.enum(['GOOD', 'FAIR', 'POOR', 'UNKNOWN']),
  /** Open observations of this class, with who is watching. */
  observers: z.array(
    z.object({
      monitoringLogId: id,
      moderatorId: id,
      moderatorName: z.string().nullable(),
      startedAt: instant,
    }),
  ),
});
export type LiveBoardItem = z.infer<typeof liveBoardItemSchema>;
export const liveBoardSchema = z.object({
  generatedAt: instant,
  /** The board is polled; the portal refreshes every 5 seconds. */
  refreshSeconds: z.int(),
  items: z.array(liveBoardItemSchema),
});
export type LiveBoardView = z.infer<typeof liveBoardSchema>;

export const adminSessionListQuerySchema = pageQuerySchema.extend({
  status: z.enum(SessionStatus).optional(),
  needsReview: booleanQuery.optional(),
  teacherId: id.optional(),
  studentId: id.optional(),
  bookingId: id.optional(),
  from: dateTimeInput.optional(),
  to: dateTimeInput.optional(),
});
export type AdminSessionListQuery = z.infer<typeof adminSessionListQuerySchema>;

export const adminSessionSchema = z.object({
  id,
  bookingId: id,
  periodId: id.nullable(),
  kind: z.enum(SessionKind),
  status: z.enum(SessionStatus),
  startsAt: instant,
  endsAt: instant,
  durationMinutes: z.int(),
  ...partySchema,
  /** The Ustad's IANA time zone; null only if their profile is gone. */
  teacherTimezone: z.string().nullable(),
  assessmentStatus: z.enum(SessionAssessmentStatus),
  replacesSessionId: id.nullable(),
  attendance: attendanceSchema,
  cancelReason: z.string().nullable(),
  cancelledAt: instant.nullable(),
  createdAt: instant,
});
export type AdminSessionView = z.infer<typeof adminSessionSchema>;
export const adminSessionPageSchema = pageSchema(adminSessionSchema);

export const connectionEventSchema = z.object({
  id,
  userId: id,
  role: z.enum(ParticipantRole),
  type: z.enum(['JOINED', 'LEFT']),
  occurredAt: instant,
});

export const adminRescheduleSchema = rescheduleSchema.omit({ requestedByMe: true }).extend({
  requestedById: id,
  respondedById: id.nullable(),
});

export const adminSessionDetailSchema = adminSessionSchema.extend({
  connectionEvents: z.array(connectionEventSchema),
  monitoringLogs: z.array(monitoringLogSchema),
  reschedules: z.array(adminRescheduleSchema),
});
export type AdminSessionDetail = z.infer<typeof adminSessionDetailSchema>;

export const qualitySummarySchema = z.object({
  sessionId: id,
  participants: z.array(
    z.object({
      userId: id,
      samples: z.int(),
      avgRttMs: z.int().nullable(),
      p95RttMs: z.int().nullable(),
      avgJitterMs: z.int().nullable(),
      /** Percent with two decimals. */
      avgPacketLossPercent: z.number().nullable(),
      maxPacketLossPercent: z.number().nullable(),
      audioOnlyPercent: z.int(),
      lastQuality: z.string().nullable(),
      firstSampleAt: instant,
      lastSampleAt: instant,
    }),
  ),
});
export type QualitySummary = z.infer<typeof qualitySummarySchema>;

// ── Monitoring history (PRD §11) ───────────────────────────────────────────

export const monitoringListQuerySchema = pageQuerySchema.extend({
  /** ACTIVE: observation still open; ENDED: closed normally; TERMINATED: the class was ended. */
  status: z.enum(['ACTIVE', 'ENDED', 'TERMINATED']).optional(),
  moderatorId: id.optional(),
  sessionId: id.optional(),
  escalated: booleanQuery.optional(),
  /** Observations started at or after this instant. */
  from: dateTimeInput.optional(),
  /** Observations started before this instant. */
  to: dateTimeInput.optional(),
});
export type MonitoringListQuery = z.infer<typeof monitoringListQuerySchema>;

export const monitoringEntrySchema = monitoringLogSchema.extend({
  status: z.enum(['ACTIVE', 'ENDED', 'TERMINATED']),
  /** Notes are one free-text field per observation. */
  hasNotes: z.boolean(),
  session: z.object({
    id,
    status: z.enum(SessionStatus),
    startsAt: instant,
    endsAt: instant,
    teacher: z.object({ id, displayName: z.string() }),
    student: z.object({ id, fullName: z.string() }),
  }),
});
export type MonitoringEntryView = z.infer<typeof monitoringEntrySchema>;
export const monitoringPageSchema = pageSchema(monitoringEntrySchema);
