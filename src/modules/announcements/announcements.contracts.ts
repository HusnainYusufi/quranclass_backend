import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';

export const announcementAudienceSchema = z.enum(['EVERYONE', 'LEARNERS', 'PARENTS', 'USTADS']);
export const announcementStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
const localeSchema = z.enum(['en', 'ur']);
/** ISO 8601 with an offset in JSON; a Date in the handler. */
const isoDateTime = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const createAnnouncementSchema = z.strictObject({
  title: z.string().trim().min(3).max(160),
  titleUr: z.string().trim().min(1).max(160).nullable().optional(),
  body: z.string().trim().min(3).max(4000),
  bodyUr: z.string().trim().min(1).max(4000).nullable().optional(),
  audience: announcementAudienceSchema.default('EVERYONE'),
  /** Show only to users of this language; null shows to all. */
  locale: localeSchema.nullable().optional(),
  pinned: z.boolean().default(false),
  startsAt: isoDateTime.nullable().optional(),
  endsAt: isoDateTime.nullable().optional(),
});
export type CreateAnnouncementBody = z.infer<typeof createAnnouncementSchema>;

export const updateAnnouncementSchema = patchOf(createAnnouncementSchema);
export type UpdateAnnouncementBody = z.infer<typeof updateAnnouncementSchema>;

export const announcementSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  titleUr: z.string().nullable(),
  body: z.string(),
  bodyUr: z.string().nullable(),
  audience: announcementAudienceSchema,
  locale: localeSchema.nullable(),
  status: announcementStatusSchema,
  pinned: z.boolean(),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type AnnouncementView = z.infer<typeof announcementSchema>;

export const announcementPageSchema = pageSchema(announcementSchema);

export const adminAnnouncementQuerySchema = pageQuerySchema.extend({
  status: announcementStatusSchema.optional(),
  audience: announcementAudienceSchema.optional(),
});
export type AdminAnnouncementQuery = z.infer<typeof adminAnnouncementQuerySchema>;

/** What a signed-in user sees on their dashboard, in their language. */
export const myAnnouncementSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  body: z.string(),
  audience: announcementAudienceSchema,
  pinned: z.boolean(),
  publishedAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
});
export type MyAnnouncementView = z.infer<typeof myAnnouncementSchema>;

export const myAnnouncementListSchema = z.object({ items: z.array(myAnnouncementSchema) });

export const myAnnouncementQuerySchema = z.object({ locale: localeSchema.default('en') });
export type MyAnnouncementQuery = z.infer<typeof myAnnouncementQuerySchema>;
