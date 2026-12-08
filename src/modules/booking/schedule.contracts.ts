import { z } from 'zod';
import { pageSchema } from '../../common/http/pagination.js';
import { ScheduleChangeStatus } from '../../generated/prisma/enums.js';
import { createBookingSchema, weeklySlotSchema, weeklySlotsSchema } from './booking.contracts.js';

/**
 * Contracts for agreement previews and recurring schedule changes (PRD §8).
 * Kept apart from booking.contracts.ts, which they build on.
 */

// ── Agreement preview ───────────────────────────────────────────────────────

/** Same body as POST /bookings: the terms the request would lead to. */
export const agreementPreviewBodySchema = createBookingSchema;
export type AgreementPreviewBody = z.infer<typeof agreementPreviewBodySchema>;

export const agreementPreviewSchema = z.object({
  /** The agreement version new bookings accept today. */
  version: z.string(),
  /**
   * The terms as they would be stored (same shape as GET
   * /bookings/:id/agreement `terms`). `payment.dueBy` is null until the Ustad
   * accepts; `document` holds the published wording, if any.
   */
  terms: z.record(z.string(), z.unknown()),
});
export type AgreementPreviewView = z.infer<typeof agreementPreviewSchema>;

/** The Ustad confirms which agreement version they read before accepting. */
export const acceptRequestSchema = z
  .object({ agreementVersion: z.string().trim().min(1).max(40).optional() })
  .default({});
export type AcceptRequestBody = z.infer<typeof acceptRequestSchema>;

// ── Schedule changes ────────────────────────────────────────────────────────

export const proposeScheduleChangeSchema = z.object({
  /** The new weekly pattern, in the booking's time zone; one slot per class a week. */
  weeklySlots: weeklySlotsSchema.min(1),
  /** First local date (booking time zone) the new times apply to. */
  effectiveFrom: z.iso.date(),
  reason: z.string().trim().max(1000).optional(),
});
export type ProposeScheduleChangeBody = z.infer<typeof proposeScheduleChangeSchema>;

export const declineScheduleChangeSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});
export type DeclineScheduleChangeBody = z.infer<typeof declineScheduleChangeSchema>;

const moveSchema = z.object({
  sessionId: z.uuid(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
});

export const scheduleChangeSchema = z.object({
  id: z.uuid(),
  bookingId: z.uuid(),
  status: z.enum(ScheduleChangeStatus),
  weeklySlots: z.array(weeklySlotSchema),
  timezone: z.string(),
  effectiveFrom: z.iso.date(),
  reason: z.string().nullable(),
  requestedBy: z.enum(['USTAD', 'LEARNER']),
  /** True when the caller proposed it. */
  mine: z.boolean(),
  /** True when the caller is the other party and it is still pending. */
  canRespond: z.boolean(),
  movedCount: z.int().nullable(),
  declineReason: z.string().nullable(),
  respondedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  /**
   * While pending: the classes that would move, recomputed now. `problem` is
   * a problem code when the change can no longer be applied as proposed.
   */
  preview: z.object({ moves: z.array(moveSchema), problem: z.string().nullable() }).nullable(),
});
export type ScheduleChangeView = z.infer<typeof scheduleChangeSchema>;
export const scheduleChangeListSchema = z.object({ items: z.array(scheduleChangeSchema) });
export const scheduleChangePageSchema = pageSchema(scheduleChangeSchema);
