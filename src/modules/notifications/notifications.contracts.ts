import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { NotificationChannel } from '../../generated/prisma/enums.js';

export const notificationListQuerySchema = pageQuerySchema.extend({
  unread: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

export const notificationSchema = z.object({
  id: z.uuid(),
  /** Template key, for example "booking_request.accepted". */
  type: z.string(),
  title: z.string(),
  body: z.string(),
  /** Portal path without the language prefix. */
  link: z.string().nullable(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export type NotificationView = z.infer<typeof notificationSchema>;

export const notificationPageSchema = pageSchema(notificationSchema);

export const unreadCountSchema = z.object({ count: z.int() });

export const readAllSchema = z.object({ updated: z.int() });

export const preferencesSchema = z.object({
  channels: z.array(
    z.object({
      channel: z.enum(NotificationChannel),
      enabled: z.boolean(),
      /** In-app notifications cannot be turned off. */
      locked: z.boolean(),
      /** Whether the platform sends on this channel yet. */
      available: z.boolean(),
    }),
  ),
});

export type PreferencesView = z.infer<typeof preferencesSchema>;

export const updatePreferencesSchema = z
  .strictObject({
    EMAIL: z.boolean().optional(),
    SMS: z.boolean().optional(),
    PUSH: z.boolean().optional(),
    WHATSAPP: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Change at least one channel.',
  });

export type UpdatePreferencesBody = z.infer<typeof updatePreferencesSchema>;
