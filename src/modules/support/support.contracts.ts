import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { TicketCategory, TicketPriority, TicketStatus } from '../../generated/prisma/enums.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const attachmentIds = z.array(z.uuid()).max(5).default([]);

export const createTicketSchema = z.strictObject({
  category: z.enum(TicketCategory),
  subject: z.string().trim().min(3).max(200),
  body: text(5000),
  sessionId: z.uuid().optional(),
  bookingId: z.uuid().optional(),
  attachmentIds,
});

export type CreateTicketBody = z.infer<typeof createTicketSchema>;

export const replySchema = z.strictObject({ body: text(5000), attachmentIds });

export type ReplyBody = z.infer<typeof replySchema>;

export const staffMessageSchema = z.strictObject({
  body: text(5000),
  /** Internal notes are never shown to the requester. */
  internal: z.boolean().default(false),
  attachmentIds,
});

export type StaffMessageBody = z.infer<typeof staffMessageSchema>;

export const updateTicketSchema = z
  .strictObject({
    status: z.enum(TicketStatus).optional(),
    priority: z.enum(TicketPriority).optional(),
    /** A staff user ID, or null to unassign. */
    assigneeId: z.uuid().nullable().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Change at least one field.',
  });

export type UpdateTicketBody = z.infer<typeof updateTicketSchema>;

/** One action on several tickets; each ticket succeeds or fails on its own. */
export const bulkTicketsSchema = z.strictObject({
  ids: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'IDs must be unique.' }),
  action: z.enum(['resolve', 'close', 'assign_me']),
});
export type BulkTicketsBody = z.infer<typeof bulkTicketsSchema>;

export const bulkTicketsResultSchema = z.object({
  results: z.array(z.object({ id: z.uuid(), ok: z.boolean(), code: z.string().nullable() })),
});
export type BulkTicketsResultView = z.infer<typeof bulkTicketsResultSchema>;

/** Categories whose finding feeds the Ustad quality score (PRD §21). */
export const COMPLAINT_CATEGORIES = ['TEACHER_COMPLAINT', 'CHILD_SAFETY'] as const;

/** Records whether a complaint was substantiated; null outcome clears it. */
export const complaintOutcomeSchema = z.strictObject({
  outcome: z.enum(['VERIFIED', 'NOT_VERIFIED']).nullable(),
  note: z.string().trim().min(3).max(1_000).optional(),
});
export type ComplaintOutcomeBody = z.infer<typeof complaintOutcomeSchema>;

export const myTicketsQuerySchema = pageQuerySchema.extend({
  status: z.enum(TicketStatus).optional(),
});

export type MyTicketsQuery = z.infer<typeof myTicketsQuerySchema>;

export const staffTicketsQuerySchema = pageQuerySchema.extend({
  status: z.enum(TicketStatus).optional(),
  category: z.enum(TicketCategory).optional(),
  priority: z.enum(TicketPriority).optional(),
  /** A staff user ID, or "me", or "none" for unassigned tickets. */
  assignee: z.union([z.uuid(), z.literal('me'), z.literal('none')]).optional(),
  /** Names, emails, phones and reference numbers (PRD §18 searchable tables). */
  q: z.string().trim().min(2).max(100).optional(),
});

export type StaffTicketsQuery = z.infer<typeof staffTicketsQuerySchema>;

export const attachmentSchema = z.object({
  id: z.uuid(),
  originalName: z.string().nullable(),
  contentType: z.string(),
  sizeBytes: z.int(),
});

export const ticketMessageSchema = z.object({
  id: z.uuid(),
  authorRole: z.enum(['REQUESTER', 'STAFF']),
  /** Staff names are shown to staff only; the requester sees the support team. */
  authorName: z.string().nullable(),
  body: z.string(),
  internal: z.boolean(),
  attachments: z.array(attachmentSchema),
  createdAt: z.iso.datetime(),
});

export const ticketSummarySchema = z.object({
  id: z.uuid(),
  number: z.string(),
  category: z.enum(TicketCategory),
  priority: z.enum(TicketPriority),
  status: z.enum(TicketStatus),
  subject: z.string(),
  assigneeId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
});

export type TicketSummaryView = z.infer<typeof ticketSummarySchema>;

export const ticketSummaryPageSchema = pageSchema(ticketSummarySchema);

/** The staff queue row: the summary plus who asked and who handles it. */
export const staffTicketSummarySchema = ticketSummarySchema.extend({
  requesterId: z.uuid(),
  requesterName: z.string().nullable(),
  assigneeName: z.string().nullable(),
});

export type StaffTicketSummaryView = z.infer<typeof staffTicketSummarySchema>;

export const staffTicketSummaryPageSchema = pageSchema(staffTicketSummarySchema);

export const ticketDetailSchema = ticketSummarySchema.extend({
  sessionId: z.uuid().nullable(),
  bookingId: z.uuid().nullable(),
  messages: z.array(ticketMessageSchema),
});

export type TicketDetailView = z.infer<typeof ticketDetailSchema>;

export const staffTicketDetailSchema = ticketDetailSchema.extend({
  requester: z.object({
    id: z.uuid(),
    fullName: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  assigneeName: z.string().nullable(),
  /** Staff finding on a complaint; null until decided or for other categories. */
  complaint: z
    .object({
      outcome: z.enum(['VERIFIED', 'NOT_VERIFIED']),
      note: z.string().nullable(),
      decidedById: z.uuid().nullable(),
      decidedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  /** Same as requester.id and requester.fullName; matches the queue rows. */
  requesterId: z.uuid(),
  requesterName: z.string().nullable(),
});

export type StaffTicketDetailView = z.infer<typeof staffTicketDetailSchema>;

export const downloadUrlSchema = z.object({ url: z.url(), expiresInSeconds: z.int() });

export type DownloadUrlView = z.infer<typeof downloadUrlSchema>;
