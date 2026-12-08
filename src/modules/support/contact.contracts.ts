import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { ContactStatus, ContactTopic } from '../../generated/prisma/enums.js';

/** The public Contact page (PRD §4): visitors without an account. */

const iso = z.iso.datetime();

export const contactMessageSchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  email: z.email().trim().toLowerCase().max(254),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,32}$/, 'Enter a phone number with digits only.')
    .optional(),
  topic: z.enum(ContactTopic),
  message: z.string().trim().min(10).max(5000),
  locale: z.enum(['en', 'ur']).default('en'),
  /**
   * Honeypot: hidden from people, so only bots fill it. A filled one is
   * answered like a success and dropped.
   */
  website: z.string().max(500).optional(),
});
export type ContactMessageBody = z.infer<typeof contactMessageSchema>;

export const contactReceiptSchema = z.object({
  /** Reference for the visitor's records, for example MSG-000123. */
  number: z.string(),
  receivedAt: iso,
});
export type ContactReceipt = z.infer<typeof contactReceiptSchema>;

// Staff ----------------------------------------------------------------------

export const contactMessageViewSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  topic: z.enum(ContactTopic),
  message: z.string(),
  locale: z.enum(['en', 'ur']),
  status: z.enum(ContactStatus),
  staffNote: z.string().nullable(),
  handledBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  handledAt: iso.nullable(),
  createdAt: iso,
});
export type ContactMessageView = z.infer<typeof contactMessageViewSchema>;
export const contactMessagePageSchema = pageSchema(contactMessageViewSchema);

export const contactMessagesQuerySchema = z.strictObject({
  ...pageQuerySchema.shape,
  status: z.enum(ContactStatus).optional(),
  topic: z.enum(ContactTopic).optional(),
  /** Name, email or MSG number. */
  q: z.string().trim().min(1).max(120).optional(),
});
export type ContactMessagesQuery = z.infer<typeof contactMessagesQuerySchema>;

export const updateContactMessageSchema = z
  .strictObject({
    status: z.enum(ContactStatus).optional(),
    staffNote: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((body) => body.status !== undefined || body.staffNote !== undefined, {
    message: 'Change the status or the note.',
  });
export type UpdateContactMessageBody = z.infer<typeof updateContactMessageSchema>;
