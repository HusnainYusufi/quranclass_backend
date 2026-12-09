import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';

const status = z.enum(['PUBLISHED', 'HIDDEN']);
const comment = z.string().trim().min(1).max(2_000);
const stars = z.int().min(1).max(5);

/**
 * The five dimensions rated next to the overall experience (PRD §21). The
 * overall experience is `rating`.
 */
export const REVIEW_DIMENSIONS = [
  'teachingQuality',
  'quranKnowledge',
  'communication',
  'punctuality',
  'professionalism',
] as const;
export type ReviewDimension = (typeof REVIEW_DIMENSIONS)[number];

const dimensionFields = {
  teachingQuality: stars,
  quranKnowledge: stars,
  communication: stars,
  punctuality: stars,
  professionalism: stars,
};

/** New reviews rate every dimension. */
export const createReviewSchema = z.strictObject({
  rating: stars,
  ...dimensionFields,
  comment: comment.optional(),
});
export type CreateReviewBody = z.infer<typeof createReviewSchema>;

export const updateReviewSchema = z
  .strictObject({ rating: stars, ...dimensionFields, comment: comment.nullable() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateReviewBody = z.infer<typeof updateReviewSchema>;

export const moderateReviewSchema = z.strictObject({ reason: z.string().trim().min(3).max(500) });
export type ModerateReviewBody = z.infer<typeof moderateReviewSchema>;

/** A published review on an Ustad's public profile. */
/** Sub-ratings; null on reviews written before they existed. */
const dimensionsView = z.object({
  teachingQuality: z.number().int().nullable(),
  quranKnowledge: z.number().int().nullable(),
  communication: z.number().int().nullable(),
  punctuality: z.number().int().nullable(),
  professionalism: z.number().int().nullable(),
});
export type ReviewDimensionsView = z.infer<typeof dimensionsView>;

export const publicReviewSchema = z.object({
  id: z.uuid(),
  rating: z.number().int(),
  dimensions: dimensionsView,
  comment: z.string().nullable(),
  authorFirstName: z.string(),
  createdAt: z.iso.datetime(),
});
export type PublicReviewView = z.infer<typeof publicReviewSchema>;

export const publicReviewPageSchema = z.object({
  items: z.array(publicReviewSchema),
  nextCursor: z.uuid().nullable(),
});

export const ownReviewSchema = z.object({
  id: z.uuid(),
  bookingId: z.uuid(),
  teacherId: z.uuid(),
  rating: z.number().int(),
  dimensions: dimensionsView,
  comment: z.string().nullable(),
  status,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type OwnReviewView = z.infer<typeof ownReviewSchema>;

export const adminReviewSchema = ownReviewSchema.extend({
  authorId: z.uuid(),
  authorName: z.string(),
  moderatedById: z.uuid().nullable(),
  moderationNote: z.string().nullable(),
  /** The reviewed Ustad and the booking's learner, for the moderation queue. */
  teacherName: z.string().nullable(),
  studentId: z.uuid().nullable(),
  studentName: z.string().nullable(),
});
export type AdminReviewView = z.infer<typeof adminReviewSchema>;

export const adminReviewPageSchema = z.object({
  items: z.array(adminReviewSchema),
  nextCursor: z.uuid().nullable(),
});

export const adminReviewQuerySchema = pageQuerySchema.extend({
  status: status.optional(),
  teacherId: z.uuid().optional(),
  maxRating: z.coerce.number().int().min(1).max(5).optional(),
});
export type AdminReviewQuery = z.infer<typeof adminReviewQuerySchema>;

/** Published-review averages for an Ustad's profile (PRD §21). */
export const reviewSummarySchema = z.object({
  teacherId: z.uuid(),
  count: z.number().int(),
  /** Overall experience, one decimal; null with no reviews. */
  average: z.number().nullable(),
  /** Count of published reviews per star, 1 to 5. */
  distribution: z.object({
    '1': z.number().int(),
    '2': z.number().int(),
    '3': z.number().int(),
    '4': z.number().int(),
    '5': z.number().int(),
  }),
  /** Average per dimension over the reviews that rated it, one decimal. */
  dimensions: z.object({
    teachingQuality: z.number().nullable(),
    quranKnowledge: z.number().nullable(),
    communication: z.number().nullable(),
    punctuality: z.number().nullable(),
    professionalism: z.number().nullable(),
  }),
});
export type ReviewSummaryView = z.infer<typeof reviewSummarySchema>;
