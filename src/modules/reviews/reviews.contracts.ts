import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';

const status = z.enum(['PUBLISHED', 'HIDDEN']);
const comment = z.string().trim().min(1).max(2_000);

export const createReviewSchema = z.strictObject({
  rating: z.int().min(1).max(5),
  comment: comment.optional(),
});
export type CreateReviewBody = z.infer<typeof createReviewSchema>;

export const updateReviewSchema = z
  .strictObject({ rating: z.int().min(1).max(5), comment: comment.nullable() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field.');
export type UpdateReviewBody = z.infer<typeof updateReviewSchema>;

export const moderateReviewSchema = z.strictObject({ reason: z.string().trim().min(3).max(500) });
export type ModerateReviewBody = z.infer<typeof moderateReviewSchema>;

/** A published review on an Ustad's public profile. */
export const publicReviewSchema = z.object({
  id: z.uuid(),
  rating: z.number().int(),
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
