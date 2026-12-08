import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, pageQuerySchema, toPage } from '../../../common/http/pagination.js';
import type { Review, ReviewStatus } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { BookingFacade, type BookingSummary } from '../../booking/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StudentsFacade } from '../../students/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { average, dimensionAverages, firstName, ratingDelta } from '../domain/rating.js';
import {
  type AdminReviewQuery,
  type AdminReviewView,
  type CreateReviewBody,
  type OwnReviewView,
  type PublicReviewView,
  REVIEW_DIMENSIONS,
  type ReviewDimension,
  type ReviewDimensionsView,
  type ReviewSummaryView,
  type UpdateReviewBody,
} from '../reviews.contracts.js';

type PageQuery = ReturnType<typeof pageQuerySchema.parse>;

/**
 * Ratings and reviews of Ustads by the paying or learning side of a booking
 * (PRD §21, P1). Behind the `reviews` feature flag. Each change keeps the
 * Ustad's rating totals in step in the same transaction.
 */
@Injectable()
export class ReviewsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly classes: ClassesFacade,
    private readonly teachers: TeachersFacade,
    private readonly identity: IdentityFacade,
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
    private readonly students: StudentsFacade,
  ) {}

  async create(actor: Actor, bookingId: string, body: CreateReviewBody): Promise<OwnReviewView> {
    await this.assertEnabled();
    const booking = await this.reviewableBooking(actor, bookingId);
    try {
      const review = await this.prisma.$transaction(async (tx) => {
        const created = await tx.review.create({
          data: {
            bookingId,
            teacherId: booking.teacherId,
            authorId: actor.userId,
            rating: body.rating,
            teachingQuality: body.teachingQuality,
            quranKnowledge: body.quranKnowledge,
            communication: body.communication,
            punctuality: body.punctuality,
            professionalism: body.professionalism,
            comment: body.comment ?? null,
          },
        });
        await this.applyDelta(tx, created.teacherId, null, created);
        await this.record(actor, 'review.created', created.id, tx, { rating: body.rating });
        return created;
      });
      return toOwnReview(review);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          'review-exists',
          'You already reviewed this booking. Edit it instead.',
        );
      }
      throw error;
    }
  }

  async getOwn(actor: Actor, bookingId: string): Promise<OwnReviewView> {
    // While reviews are off, a learner must not be offered a form that cannot submit.
    await this.assertEnabled();
    return toOwnReview(await this.ownReview(actor, bookingId));
  }

  async update(actor: Actor, bookingId: string, body: UpdateReviewBody): Promise<OwnReviewView> {
    await this.assertEnabled();
    const before = await this.ownReview(actor, bookingId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const after = await this.compareAndSet(tx, before, {
        ...(body.rating !== undefined ? { rating: body.rating } : {}),
        ...pickDimensions(body),
        ...(body.comment !== undefined ? { comment: body.comment } : {}),
      });
      await this.applyDelta(tx, before.teacherId, before, after);
      await this.record(actor, 'review.updated', before.id, tx, {
        ratingBefore: before.rating,
        ratingAfter: after.rating,
      });
      return after;
    });
    return toOwnReview(updated);
  }

  async listForTeacher(teacherId: string, query: PageQuery): Promise<Page<PublicReviewView>> {
    await this.assertEnabled();
    const rows = await this.prisma.review.findMany({
      where: {
        teacherId,
        status: 'PUBLISHED',
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const authors = await this.identity.findContacts(page.items.map((review) => review.authorId));
    return {
      items: page.items.map((review) => ({
        id: review.id,
        rating: review.rating,
        dimensions: dimensionsOf(review),
        comment: review.comment,
        authorFirstName: firstName(authors.get(review.authorId)?.fullName ?? ''),
        createdAt: review.createdAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
    };
  }

  /** Overall average, star distribution and per-dimension averages of published reviews. */
  async summary(teacherId: string): Promise<ReviewSummaryView> {
    await this.assertEnabled();
    const [stars, dims] = await Promise.all([
      this.prisma.review.groupBy({
        by: ['rating'],
        where: { teacherId, status: 'PUBLISHED' },
        _count: { _all: true },
      }),
      this.prisma.review.aggregate({
        where: { teacherId, status: 'PUBLISHED' },
        _sum: {
          teachingQuality: true,
          quranKnowledge: true,
          communication: true,
          punctuality: true,
          professionalism: true,
        },
        _count: {
          teachingQuality: true,
          quranKnowledge: true,
          communication: true,
          punctuality: true,
          professionalism: true,
        },
      }),
    ]);
    const distribution = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    let count = 0;
    let sum = 0;
    for (const row of stars) {
      const key = String(row.rating) as keyof typeof distribution;
      if (key in distribution) distribution[key] = row._count._all;
      count += row._count._all;
      sum += row.rating * row._count._all;
    }
    const rows = Object.fromEntries(
      REVIEW_DIMENSIONS.map((key) => [key, { sum: dims._sum[key] ?? 0, count: dims._count[key] }]),
    ) as Record<ReviewDimension, { sum: number; count: number }>;
    return {
      teacherId,
      count,
      average: average(sum, count),
      distribution,
      dimensions: dimensionAverages(rows),
    };
  }

  async listForAdmin(query: AdminReviewQuery): Promise<Page<AdminReviewView>> {
    const rows = await this.prisma.review.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.maxRating ? { rating: { lte: query.maxRating } } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: await this.toAdminViews(page.items), nextCursor: page.nextCursor };
  }

  /** Hides (or restores) a review; the Ustad's rating totals follow. */
  async moderate(
    actor: Actor,
    reviewId: string,
    to: ReviewStatus,
    reason: string,
  ): Promise<AdminReviewView> {
    const before = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!before) {
      throw new NotFoundError('review-not-found', 'The review does not exist.');
    }
    if (before.status === to) {
      throw new InvalidStateError(
        'review-status-unchanged',
        `The review is already ${to.toLowerCase()}.`,
      );
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const after = await this.compareAndSet(tx, before, {
        status: to,
        moderatedById: actor.userId,
        moderationNote: reason,
      });
      await this.applyDelta(tx, before.teacherId, before, after);
      await this.record(
        actor,
        to === 'HIDDEN' ? 'review.hidden' : 'review.restored',
        reviewId,
        tx,
        {
          reason,
        },
      );
      return after;
    });
    const [view] = await this.toAdminViews([updated]);
    return view as AdminReviewView;
  }

  /** Staff rows with the author, Ustad and learner names, through their modules' facades. */
  private async toAdminViews(reviews: readonly Review[]): Promise<AdminReviewView[]> {
    const [authors, teachers, studentIds] = await Promise.all([
      this.identity.findContacts(reviews.map((review) => review.authorId)),
      this.teachers.findSummaries(reviews.map((review) => review.teacherId)),
      this.bookings.studentIdsFor(reviews.map((review) => review.bookingId)),
    ]);
    const students = await this.students.findSummaries([...new Set(studentIds.values())]);
    return reviews.map((review) => {
      const studentId = studentIds.get(review.bookingId) ?? null;
      return {
        ...toAdminReview(review, authors.get(review.authorId)?.fullName),
        teacherName: teachers.get(review.teacherId)?.displayName ?? null,
        studentId,
        studentName: studentId ? (students.get(studentId)?.fullName ?? null) : null,
      };
    });
  }

  /** The booking, once the actor may review it: a party, not the Ustad, enough completed classes. */
  private async reviewableBooking(actor: Actor, bookingId: string): Promise<BookingSummary> {
    const booking = await this.bookings.findBooking(bookingId);
    if (!booking || !(await this.bookings.isParty(actor.userId, bookingId))) {
      throw new NotFoundError('booking-not-found', 'The booking does not exist.');
    }
    const ownTeacher = await this.teachers.findByUserId(actor.userId);
    if (ownTeacher?.id === booking.teacherId) {
      throw new ForbiddenError('ustad-cannot-review', 'Ustads cannot review their own classes.');
    }
    const required = await this.settings.get('reviews.minCompletedSessions');
    const { completed } = await this.classes.bookingSessionStats(bookingId);
    if (completed < required) {
      throw new InvalidStateError(
        'not-enough-classes',
        'You can review after more classes are completed.',
        { required, completed },
      );
    }
    return booking;
  }

  private async ownReview(actor: Actor, bookingId: string): Promise<Review> {
    const review = await this.prisma.review.findUnique({
      where: { bookingId_authorId: { bookingId, authorId: actor.userId } },
    });
    if (!review) {
      throw new NotFoundError('review-not-found', 'You have not reviewed this booking.');
    }
    return review;
  }

  /** Updates only if nobody changed rating or status meanwhile. */
  private async compareAndSet(
    tx: Tx,
    before: Review,
    data: Partial<
      Pick<
        Review,
        'rating' | 'comment' | 'status' | 'moderatedById' | 'moderationNote' | ReviewDimension
      >
    >,
  ): Promise<Review> {
    const result = await tx.review.updateMany({
      where: { id: before.id, rating: before.rating, status: before.status },
      data,
    });
    if (result.count !== 1) {
      throw new ConflictError(
        'review-changed',
        'The review changed meanwhile. Reload and try again.',
      );
    }
    return tx.review.findUniqueOrThrow({ where: { id: before.id } });
  }

  private async applyDelta(
    tx: Tx,
    teacherId: string,
    before: Review | null,
    after: Review | null,
  ): Promise<void> {
    const { sumDelta, countDelta } = ratingDelta(before, after);
    if (sumDelta !== 0 || countDelta !== 0) {
      await this.teachers.applyRating(tx, teacherId, sumDelta, countDelta);
    }
  }

  private async assertEnabled(): Promise<void> {
    if (!(await this.settings.isEnabled('reviews'))) {
      throw new NotFoundError('reviews-disabled', 'Reviews are not available yet.');
    }
  }

  private record(
    actor: Actor,
    action: string,
    reviewId: string,
    tx: Tx,
    metadata: Record<string, string | number>,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'review', entityId: reviewId, metadata },
      tx,
    );
  }
}

function toOwnReview(review: Review): OwnReviewView {
  return {
    id: review.id,
    bookingId: review.bookingId,
    teacherId: review.teacherId,
    rating: review.rating,
    dimensions: dimensionsOf(review),
    comment: review.comment,
    status: review.status,
    createdAt: review.createdAt.toISOString(),
    updatedAt: review.updatedAt.toISOString(),
  };
}

function toAdminReview(
  review: Review,
  authorName: string | undefined,
): Omit<AdminReviewView, 'teacherName' | 'studentId' | 'studentName'> {
  return {
    ...toOwnReview(review),
    authorId: review.authorId,
    authorName: authorName ?? '',
    moderatedById: review.moderatedById,
    moderationNote: review.moderationNote,
  };
}

function dimensionsOf(review: Review): ReviewDimensionsView {
  return {
    teachingQuality: review.teachingQuality,
    quranKnowledge: review.quranKnowledge,
    communication: review.communication,
    punctuality: review.punctuality,
    professionalism: review.professionalism,
  };
}

/** The dimensions an update sets, leaving the others alone. */
function pickDimensions(body: UpdateReviewBody): Partial<Record<ReviewDimension, number>> {
  const out: Partial<Record<ReviewDimension, number>> = {};
  for (const key of REVIEW_DIMENSIONS) {
    const value = body[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}
