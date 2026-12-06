import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Env } from '../../../config/env.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { StorageFacade } from '../../storage/index.js';
import type {
  BlogPostSummary,
  BlogPostView,
  BlogQuery,
  FaqView,
  Locale,
  PageView,
  TestimonialView,
} from '../cms.contracts.js';
import {
  toBlogPostSummary,
  toBlogPostView,
  toFaqView,
  toPageView,
  toTestimonialView,
} from './views.js';

const MEDIA_URL_TTL_SECONDS = 10 * 60;

/** Public, published website content (PRD §4). */
@Injectable()
export class CmsQueries {
  private readonly apiPublicUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageFacade,
    config: ConfigService<Env, true>,
  ) {
    this.apiPublicUrl = config.get('API_PUBLIC_URL', { infer: true });
  }

  /** A published page; falls back to English when the Urdu version does not exist yet. */
  async page(slug: string, locale: Locale): Promise<PageView> {
    const pages = await this.prisma.cmsPage.findMany({
      where: {
        slug,
        status: 'PUBLISHED',
        locale: { in: locale === 'en' ? ['en'] : [locale, 'en'] },
      },
    });
    const page = pages.find((candidate) => candidate.locale === locale) ?? pages[0];
    if (!page) {
      throw new NotFoundError('page-not-found', 'The page does not exist.');
    }
    return toPageView(page);
  }

  async blog(query: BlogQuery): Promise<Page<BlogPostSummary>> {
    const rows = await this.prisma.blogPost.findMany({
      where: {
        status: 'PUBLISHED',
        locale: query.locale,
        ...(query.tag ? { tags: { has: query.tag.toLowerCase() } } : {}),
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

  async blogPost(slug: string, locale: Locale): Promise<BlogPostView> {
    const post = await this.prisma.blogPost.findUnique({
      where: { slug_locale: { slug, locale } },
    });
    if (!post || post.status !== 'PUBLISHED') {
      throw new NotFoundError('post-not-found', 'The post does not exist.');
    }
    return toBlogPostView(post, this.apiPublicUrl);
  }

  async faqs(locale: Locale): Promise<FaqView[]> {
    const rows = await this.prisma.faq.findMany({
      where: { locale, published: true },
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toFaqView);
  }

  async testimonials(locale: Locale): Promise<TestimonialView[]> {
    const rows = await this.prisma.testimonial.findMany({
      where: { locale, published: true },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toTestimonialView);
  }

  /** Website images only: other files are never served through this link. */
  async mediaUrl(fileId: string): Promise<string> {
    const [file] = await this.storage.findFiles([fileId]);
    if (!file || file.purpose !== 'CMS_MEDIA') {
      throw new NotFoundError('file-not-found', 'The file does not exist.');
    }
    return this.storage.downloadUrl(fileId, MEDIA_URL_TTL_SECONDS);
  }
}
