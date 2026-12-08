import { z } from 'zod';
import { timeZoneSchema } from '../../common/time/timezone.js';
import { ExceptionKind } from '../../generated/prisma/enums.js';
import { hasOverlappingWindows } from './domain/availability.js';

/** Platform holidays are written in Pakistan time (PRD §8). */
export const HOLIDAY_TIMEZONE = 'Asia/Karachi';

const minute = z.int().min(0).max(1440);

export const weeklyWindowSchema = z
  .object({
    /** ISO weekday: 1 = Monday ... 7 = Sunday. */
    weekday: z.int().min(1).max(7),
    startMinute: minute,
    endMinute: minute,
  })
  .refine((window) => window.startMinute < window.endMinute, {
    message: 'A window must end after it starts, on the same day.',
    path: ['endMinute'],
  });

export const putAvailabilitySchema = z.object({
  /** Defaults to the Ustad's profile time zone. */
  timezone: timeZoneSchema.optional(),
  windows: z
    .array(weeklyWindowSchema)
    .max(70)
    .refine((windows) => !hasOverlappingWindows(windows), 'Windows on the same day overlap.'),
});
export type PutAvailabilityBody = z.infer<typeof putAvailabilitySchema>;

export const availabilitySchema = z.object({
  timezone: z.string(),
  windows: z.array(z.object({ weekday: z.int(), startMinute: z.int(), endMinute: z.int() })),
});
export type AvailabilityView = z.infer<typeof availabilitySchema>;

export const createExceptionSchema = z
  .object({
    kind: z.enum(ExceptionKind),
    startsAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    endsAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    reason: z.string().trim().max(500).optional(),
    /**
     * Booked classes fall in this time: add it anyway. Both sides are then
     * asked to move those classes. Without it the API answers 409
     * `time-off-conflicts-classes` listing them.
     */
    acknowledgeConflicts: z.boolean().default(false),
  })
  .refine((body) => body.startsAt < body.endsAt, {
    message: 'The end must be after the start.',
    path: ['endsAt'],
  });
export type CreateExceptionBody = z.infer<typeof createExceptionSchema>;

export const exceptionSchema = z.object({
  id: z.uuid(),
  kind: z.enum(ExceptionKind),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  reason: z.string().nullable(),
});
export type ExceptionView = z.infer<typeof exceptionSchema>;

const isoDateInput = z.iso.date();

export const createHolidaySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    nameUr: z.string().trim().min(1).max(120).optional(),
    startsOn: isoDateInput,
    endsOn: isoDateInput,
    /** Booked classes fall on these days: add the holiday anyway and notify both sides. */
    acknowledgeConflicts: z.boolean().default(false),
  })
  .refine((body) => body.startsOn <= body.endsOn, {
    message: 'The last day cannot be before the first day.',
    path: ['endsOn'],
  });
export type CreateHolidayBody = z.infer<typeof createHolidaySchema>;

export const holidaySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  nameUr: z.string().nullable(),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
});
export type HolidayView = z.infer<typeof holidaySchema>;

export const holidayListQuerySchema = z.object({
  from: isoDateInput.optional(),
});
export type HolidayListQuery = z.infer<typeof holidayListQuerySchema>;

export const freeSlotsQuerySchema = z.object({
  from: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .optional(),
  to: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .optional(),
  /** Class length in minutes. */
  duration: z.coerce.number().int().min(10).max(180).default(30),
});
export type FreeSlotsQuery = z.infer<typeof freeSlotsQuerySchema>;

export const freeSlotsSchema = z.object({
  teacherId: z.uuid(),
  timezone: z.string(),
  durationMinutes: z.int(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  /** Start instants (UTC) where a class of this length fits. */
  slots: z.array(z.iso.datetime()),
});
export type FreeSlotsView = z.infer<typeof freeSlotsSchema>;

// ── Clashes with booked classes (PRD §8) ────────────────────────────────────

export const sessionConflictSchema = z.object({
  sessionId: z.uuid(),
  bookingId: z.uuid(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  /** TENTATIVE (held, unpaid) or SCHEDULED. */
  status: z.string(),
  teacherId: z.uuid(),
  studentId: z.uuid(),
  studentName: z.string(),
  /** What the class clashes with. */
  source: z.enum(['TIME_OFF', 'HOLIDAY', 'LEARNER_TIME_OFF']),
});
export type SessionConflictView = z.infer<typeof sessionConflictSchema>;
export const sessionConflictListSchema = z.object({ items: z.array(sessionConflictSchema) });

// ── Learner time off (PRD §8) ───────────────────────────────────────────────

export const createLearnerTimeOffSchema = z
  .object({
    startsOn: isoDateInput,
    endsOn: isoDateInput,
    /** Zone the dates are in; defaults to the caller's profile zone. */
    timezone: timeZoneSchema.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((body) => body.startsOn <= body.endsOn, {
    message: 'The last day cannot be before the first day.',
    path: ['endsOn'],
  });
export type CreateLearnerTimeOffBody = z.infer<typeof createLearnerTimeOffSchema>;

export const learnerTimeOffSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
  timezone: z.string(),
  reason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type LearnerTimeOffView = z.infer<typeof learnerTimeOffSchema>;
export const learnerTimeOffListSchema = z.object({ items: z.array(learnerTimeOffSchema) });

/** The new time off and the booked classes inside it, to move or keep. */
export const learnerTimeOffCreatedSchema = z.object({
  timeOff: learnerTimeOffSchema,
  conflicts: z.array(sessionConflictSchema),
});
export type LearnerTimeOffCreatedView = z.infer<typeof learnerTimeOffCreatedSchema>;

/** Holiday creation result: the holiday and how many booked classes it touched. */
export const holidayCreatedSchema = holidaySchema.extend({ conflictingClasses: z.int() });
export type HolidayCreatedView = z.infer<typeof holidayCreatedSchema>;
