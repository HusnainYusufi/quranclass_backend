import { z } from 'zod';
import { patchOf } from '../../common/http/patch-schema.js';
import { pageQuerySchema } from '../../common/http/pagination.js';

export const localeSchema = z.enum(['en', 'ur']);
export type Locale = z.infer<typeof localeSchema>;

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lower-case words joined by dashes.');

const contentStatus = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
const markdown = z.string().trim().min(1).max(100_000);
const seoTitle = z.string().trim().max(70);
const seoDescription = z.string().trim().max(170);
const iso = z.iso.datetime();

export const localeQuerySchema = z.object({ locale: localeSchema.default('en') });
export type LocaleQuery = z.infer<typeof localeQuerySchema>;

// Pages ----------------------------------------------------------------------

export const pageViewSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  locale: localeSchema,
  title: z.string(),
  body: z.string(),
  seoTitle: z.string().nullable(),
  seoDescription: z.string().nullable(),
  status: contentStatus,
  publishedAt: iso.nullable(),
  updatedAt: iso,
});
export type PageView = z.infer<typeof pageViewSchema>;

/** A published page in the public index (sitemap, footer, help centre); no body. */
export const pageSummarySchema = z.object({
  slug: z.string(),
  locale: localeSchema,
  title: z.string(),
  seoDescription: z.string().nullable(),
  publishedAt: iso.nullable(),
  updatedAt: iso,
});
export type PageSummary = z.infer<typeof pageSummarySchema>;

/** Every published page, or one language's with `locale`. */
export const pageIndexQuerySchema = z.strictObject({ locale: localeSchema.optional() });
export type PageIndexQuery = z.infer<typeof pageIndexQuerySchema>;

export const createPageSchema = z.strictObject({
  slug: slugSchema,
  locale: localeSchema,
  title: z.string().trim().min(1).max(200),
  body: markdown,
  seoTitle: seoTitle.optional(),
  seoDescription: seoDescription.optional(),
});
export type CreatePageBody = z.infer<typeof createPageSchema>;

export const updatePageSchema = patchOf(createPageSchema.omit({ locale: true })).refine(
  (body) => Object.keys(body).length > 0,
  'Change at least one field.',
);
export type UpdatePageBody = z.infer<typeof updatePageSchema>;

// Blog -----------------------------------------------------------------------

export const blogPostViewSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  locale: localeSchema,
  title: z.string(),
  excerpt: z.string().nullable(),
  body: z.string(),
  coverUrl: z.url().nullable(),
  authorName: z.string(),
  tags: z.array(z.string()),
  seoTitle: z.string().nullable(),
  seoDescription: z.string().nullable(),
  status: contentStatus,
  publishedAt: iso.nullable(),
  updatedAt: iso,
});
export type BlogPostView = z.infer<typeof blogPostViewSchema>;

/** List rows leave out the body. */
export const blogPostSummarySchema = blogPostViewSchema.omit({ body: true });
export type BlogPostSummary = z.infer<typeof blogPostSummarySchema>;

export const blogPageSchema = z.object({
  items: z.array(blogPostSummarySchema),
  nextCursor: z.uuid().nullable(),
});

export const blogQuerySchema = pageQuerySchema.extend({
  locale: localeSchema.default('en'),
  tag: z.string().trim().min(1).max(40).optional(),
});
export type BlogQuery = z.infer<typeof blogQuerySchema>;

export const adminBlogQuerySchema = pageQuerySchema.extend({
  locale: localeSchema.optional(),
  status: contentStatus.optional(),
});
export type AdminBlogQuery = z.infer<typeof adminBlogQuerySchema>;

/** Uploaded CMS images (covers and inline media), newest first. */
export const cmsMediaQuerySchema = pageQuerySchema.extend({
  /** Part of the original file name. */
  q: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['PENDING_SCAN', 'CLEAN', 'INFECTED']).optional(),
});
export type CmsMediaQuery = z.infer<typeof cmsMediaQuerySchema>;

export const cmsMediaSchema = z.object({
  id: z.uuid(),
  originalName: z.string().nullable(),
  contentType: z.string(),
  sizeBytes: z.int(),
  /** Only CLEAN files can be shown or attached as covers. */
  status: z.enum(['PENDING_SCAN', 'CLEAN', 'INFECTED']),
  uploadedById: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  /** Stable public link (redirects to a fresh signed URL); use it in published content. */
  publicUrl: z.string(),
  /** Signed inline link for previews; null until the file is CLEAN. */
  thumbnailUrl: z.string().nullable(),
  /** Signed link that downloads under the original name; null until CLEAN. */
  downloadUrl: z.string().nullable(),
  /** When the signed links stop working; null when there are none. */
  urlsExpireAt: z.iso.datetime().nullable(),
});
export type CmsMediaView = z.infer<typeof cmsMediaSchema>;

export const cmsMediaPageSchema = z.object({
  items: z.array(cmsMediaSchema),
  nextCursor: z.uuid().nullable(),
});

const tagSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .transform((tag) => tag.toLowerCase());

export const createBlogPostSchema = z.strictObject({
  slug: slugSchema,
  locale: localeSchema,
  title: z.string().trim().min(1).max(200),
  excerpt: z.string().trim().max(500).optional(),
  body: markdown,
  coverFileId: z.uuid().optional(),
  authorName: z.string().trim().min(2).max(120),
  tags: z.array(tagSchema).max(10).default([]),
  seoTitle: seoTitle.optional(),
  seoDescription: seoDescription.optional(),
});
export type CreateBlogPostBody = z.infer<typeof createBlogPostSchema>;

export const updateBlogPostSchema = patchOf(
  createBlogPostSchema.omit({ locale: true }).extend({ coverFileId: z.uuid().nullable() }),
).refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateBlogPostBody = z.infer<typeof updateBlogPostSchema>;

// FAQs and testimonials ----------------------------------------------------

export const faqViewSchema = z.object({
  id: z.uuid(),
  locale: localeSchema,
  category: z.string(),
  question: z.string(),
  answer: z.string(),
  sortOrder: z.number().int(),
  published: z.boolean(),
});
export type FaqView = z.infer<typeof faqViewSchema>;

export const createFaqSchema = z.strictObject({
  locale: localeSchema,
  category: z.string().trim().min(2).max(60),
  question: z.string().trim().min(5).max(300),
  answer: z.string().trim().min(5).max(5_000),
  sortOrder: z.int().min(0).max(10_000).default(0),
  published: z.boolean().default(true),
});
export type CreateFaqBody = z.infer<typeof createFaqSchema>;

export const updateFaqSchema = patchOf(createFaqSchema).refine(
  (body) => Object.keys(body).length > 0,
  'Change at least one field.',
);
export type UpdateFaqBody = z.infer<typeof updateFaqSchema>;

/**
 * Testimonials must come from real people who agreed to be quoted; the admin
 * form asks for that confirmation. Nothing is seeded.
 */
export const testimonialViewSchema = z.object({
  id: z.uuid(),
  locale: localeSchema,
  authorName: z.string(),
  authorRole: z.string().nullable(),
  quote: z.string(),
  sortOrder: z.number().int(),
  published: z.boolean(),
});
export type TestimonialView = z.infer<typeof testimonialViewSchema>;

export const createTestimonialSchema = z.strictObject({
  locale: localeSchema,
  authorName: z.string().trim().min(2).max(120),
  authorRole: z.string().trim().max(120).optional(),
  quote: z.string().trim().min(10).max(1_000),
  sortOrder: z.int().min(0).max(10_000).default(0),
  published: z.boolean().default(false),
  /** The person agreed to be quoted under this name. Required to create. */
  consentConfirmed: z.literal(true, 'Confirm that the person agreed to be quoted.'),
});
export type CreateTestimonialBody = z.infer<typeof createTestimonialSchema>;

export const updateTestimonialSchema = patchOf(
  createTestimonialSchema.omit({ consentConfirmed: true }),
).refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateTestimonialBody = z.infer<typeof updateTestimonialSchema>;
