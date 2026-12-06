import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Actor } from '../../../common/auth/principal.js';
import { ConflictError, NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Env } from '../../../config/env.js';
import type { ContentStatus, Prisma } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { StorageFacade } from '../../storage/index.js';
import type {
  CmsMediaQuery,
  CmsMediaView,
  AdminBlogQuery,
  BlogPostSummary,
  BlogPostView,
  CreateBlogPostBody,
  CreateFaqBody,
  CreatePageBody,
  CreateTestimonialBody,
  FaqView,
  Locale,
  PageView,
  TestimonialView,
  UpdateBlogPostBody,
  UpdateFaqBody,
  UpdatePageBody,
  UpdateTestimonialBody,
} from '../cms.contracts.js';
import {
  mediaUrl,
  toBlogPostSummary,
  toBlogPostView,
  toFaqView,
  toPageView,
  toTestimonialView,
} from './views.js';

export type PublishAction = 'publish' | 'unpublish' | 'archive';

/** Signed media links in the admin library last this long. */
const MEDIA_LIST_URL_TTL_SECONDS = 15 * 60;

const TARGET: Record<PublishAction, ContentStatus> = {
  publish: 'PUBLISHED',
  unpublish: 'DRAFT',
  archive: 'ARCHIVED',
};

/** Content management for staff with cms.manage (PRD §4). Every change is audited. */
@Injectable()
export class CmsAdminUseCases {
  private readonly apiPublicUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageFacade,
    private readonly audit: AuditFacade,
    config: ConfigService<Env, true>,
  ) {
    this.apiPublicUrl = config.get('API_PUBLIC_URL', { infer: true });
  }

  /** The CMS image library, with signed preview and download links. */
  async listMedia(query: CmsMediaQuery): Promise<Page<CmsMediaView>> {
    const rows = await this.storage.listByPurpose('CMS_MEDIA', {
      cursor: query.cursor,
      limit: query.limit,
      q: query.q,
      status: query.status,
    });
    const page = toPage(rows, query.limit);
    const items = await Promise.all(
      page.items.map(async (file): Promise<CmsMediaView> => {
        const urls = await this.storage.signedUrls(file, MEDIA_LIST_URL_TTL_SECONDS);
        return {
          id: file.id,
          originalName: file.originalName,
          contentType: file.contentType,
          sizeBytes: file.sizeBytes,
          status: file.status as CmsMediaView['status'],
          uploadedById: file.uploadedById,
          createdAt: file.createdAt.toISOString(),
          publicUrl: mediaUrl(this.apiPublicUrl, file.id),
          thumbnailUrl: urls?.viewUrl ?? null,
          downloadUrl: urls?.downloadUrl ?? null,
          urlsExpireAt: urls?.expiresAt.toISOString() ?? null,
        };
      }),
    );
    return { items, nextCursor: page.nextCursor };
  }

  // Pages ------------------------------------------------------------------

  async listPages(locale?: Locale): Promise<PageView[]> {
    const rows = await this.prisma.cmsPage.findMany({
      where: locale ? { locale } : {},
      orderBy: [{ slug: 'asc' }, { locale: 'asc' }],
    });
    return rows.map(toPageView);
  }

  async getPage(id: string): Promise<PageView> {
    return toPageView(await this.findPage(id));
  }

  async createPage(actor: Actor, body: CreatePageBody): Promise<PageView> {
    const page = await this.write(actor, 'cms_page.created', 'cms_page', async (tx) =>
      tx.cmsPage.create({ data: { ...body, updatedById: actor.userId } }),
    );
    return toPageView(page);
  }

  async updatePage(actor: Actor, id: string, body: UpdatePageBody): Promise<PageView> {
    await this.findPage(id);
    const page = await this.write(actor, 'cms_page.updated', 'cms_page', (tx) =>
      tx.cmsPage.update({ where: { id }, data: { ...body, updatedById: actor.userId } }),
    );
    return toPageView(page);
  }

  async setPageStatus(actor: Actor, id: string, action: PublishAction): Promise<PageView> {
    const current = await this.findPage(id);
    const page = await this.write(actor, `cms_page.${action}ed`, 'cms_page', (tx) =>
      tx.cmsPage.update({
        where: { id },
        data: { ...statusChange(action, current.publishedAt), updatedById: actor.userId },
      }),
    );
    return toPageView(page);
  }

  // Blog -------------------------------------------------------------------

  async listPosts(query: AdminBlogQuery): Promise<Page<BlogPostSummary>> {
    const rows = await this.prisma.blogPost.findMany({
      where: {
        ...(query.locale ? { locale: query.locale } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return {
      items: page.items.map((post) => toBlogPostSummary(post, this.apiPublicUrl)),
      nextCursor: page.nextCursor,
    };
  }

  async getPost(id: string): Promise<BlogPostView> {
    return toBlogPostView(await this.findPost(id), this.apiPublicUrl);
  }

  async createPost(actor: Actor, body: CreateBlogPostBody): Promise<BlogPostView> {
    if (body.coverFileId) {
      await this.storage.requireAttachable(body.coverFileId, actor.userId, 'CMS_MEDIA');
    }
    const post = await this.write(actor, 'blog_post.created', 'blog_post', (tx) =>
      tx.blogPost.create({ data: { ...body, updatedById: actor.userId } }),
    );
    return toBlogPostView(post, this.apiPublicUrl);
  }

  async updatePost(actor: Actor, id: string, body: UpdateBlogPostBody): Promise<BlogPostView> {
    const current = await this.findPost(id);
    if (body.coverFileId && body.coverFileId !== current.coverFileId) {
      await this.storage.requireAttachable(body.coverFileId, actor.userId, 'CMS_MEDIA');
    }
    const post = await this.write(actor, 'blog_post.updated', 'blog_post', (tx) =>
      tx.blogPost.update({ where: { id }, data: { ...body, updatedById: actor.userId } }),
    );
    return toBlogPostView(post, this.apiPublicUrl);
  }

  async setPostStatus(actor: Actor, id: string, action: PublishAction): Promise<BlogPostView> {
    const current = await this.findPost(id);
    const post = await this.write(actor, `blog_post.${action}ed`, 'blog_post', (tx) =>
      tx.blogPost.update({
        where: { id },
        data: { ...statusChange(action, current.publishedAt), updatedById: actor.userId },
      }),
    );
    return toBlogPostView(post, this.apiPublicUrl);
  }

  // FAQs -------------------------------------------------------------------

  async listFaqs(locale?: Locale): Promise<FaqView[]> {
    const rows = await this.prisma.faq.findMany({
      where: locale ? { locale } : {},
      orderBy: [{ locale: 'asc' }, { category: 'asc' }, { sortOrder: 'asc' }],
    });
    return rows.map(toFaqView);
  }

  async createFaq(actor: Actor, body: CreateFaqBody): Promise<FaqView> {
    const faq = await this.write(actor, 'faq.created', 'faq', (tx) =>
      tx.faq.create({ data: body }),
    );
    return toFaqView(faq);
  }

  async updateFaq(actor: Actor, id: string, body: UpdateFaqBody): Promise<FaqView> {
    await this.mustExist(this.prisma.faq.count({ where: { id } }), 'faq-not-found');
    const faq = await this.write(actor, 'faq.updated', 'faq', (tx) =>
      tx.faq.update({ where: { id }, data: body }),
    );
    return toFaqView(faq);
  }

  async deleteFaq(actor: Actor, id: string): Promise<void> {
    await this.mustExist(this.prisma.faq.count({ where: { id } }), 'faq-not-found');
    await this.write(actor, 'faq.deleted', 'faq', (tx) => tx.faq.delete({ where: { id } }));
  }

  // Testimonials ------------------------------------------------------------

  async listTestimonials(locale?: Locale): Promise<TestimonialView[]> {
    const rows = await this.prisma.testimonial.findMany({
      where: locale ? { locale } : {},
      orderBy: [{ locale: 'asc' }, { sortOrder: 'asc' }],
    });
    return rows.map(toTestimonialView);
  }

  async createTestimonial(actor: Actor, body: CreateTestimonialBody): Promise<TestimonialView> {
    const { consentConfirmed, ...data } = body;
    const testimonial = await this.write(
      actor,
      'testimonial.created',
      'testimonial',
      (tx) => tx.testimonial.create({ data }),
      { consentConfirmed },
    );
    return toTestimonialView(testimonial);
  }

  async updateTestimonial(
    actor: Actor,
    id: string,
    body: UpdateTestimonialBody,
  ): Promise<TestimonialView> {
    await this.mustExist(this.prisma.testimonial.count({ where: { id } }), 'testimonial-not-found');
    const testimonial = await this.write(actor, 'testimonial.updated', 'testimonial', (tx) =>
      tx.testimonial.update({ where: { id }, data: body }),
    );
    return toTestimonialView(testimonial);
  }

  async deleteTestimonial(actor: Actor, id: string): Promise<void> {
    await this.mustExist(this.prisma.testimonial.count({ where: { id } }), 'testimonial-not-found');
    await this.write(actor, 'testimonial.deleted', 'testimonial', (tx) =>
      tx.testimonial.delete({ where: { id } }),
    );
  }

  // Helpers ----------------------------------------------------------------

  /** Runs one change and its audit row in a transaction; a duplicate slug becomes 409. */
  private async write<T extends { id: string }>(
    actor: Actor,
    action: string,
    entityType: string,
    change: (tx: Tx) => Promise<T>,
    metadata?: Prisma.InputJsonObject,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await change(tx);
        await this.audit.record(
          {
            actorId: actor.userId,
            action,
            entityType,
            entityId: row.id,
            ...(metadata ? { metadata } : {}),
          },
          tx,
        );
        return row;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('slug-in-use', 'This address is already used in this language.');
      }
      throw error;
    }
  }

  private async findPage(id: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!page) {
      throw new NotFoundError('page-not-found', 'The page does not exist.');
    }
    return page;
  }

  private async findPost(id: string) {
    const post = await this.prisma.blogPost.findUnique({ where: { id } });
    if (!post) {
      throw new NotFoundError('post-not-found', 'The post does not exist.');
    }
    return post;
  }

  private async mustExist(count: Promise<number>, code: string): Promise<void> {
    if ((await count) === 0) {
      throw new NotFoundError(code, 'The item does not exist.');
    }
  }
}

/** Status columns for a publish action; the first publication date is kept. */
export function statusChange(
  action: PublishAction,
  publishedAt: Date | null,
): { status: ContentStatus; publishedAt: Date | null } {
  const status = TARGET[action];
  return {
    status,
    publishedAt: status === 'PUBLISHED' ? (publishedAt ?? new Date()) : publishedAt,
  };
}
