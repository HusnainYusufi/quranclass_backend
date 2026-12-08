import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';

export interface PublishedPage {
  readonly slug: string;
  readonly locale: 'en' | 'ur';
  readonly title: string;
  /** Markdown. */
  readonly body: string;
  readonly publishedAt: Date | null;
  readonly updatedAt: Date;
}

/** The CMS module's API for other modules: read-only access to published pages. */
@Injectable()
export class CmsFacade {
  constructor(private readonly prisma: PrismaService) {}

  /** The published page in exactly this locale, or null. No fallback to English. */
  async publishedPage(slug: string, locale: 'en' | 'ur'): Promise<PublishedPage | null> {
    const page = await this.prisma.cmsPage.findUnique({
      where: { slug_locale: { slug, locale } },
    });
    if (page?.status !== 'PUBLISHED') {
      return null;
    }
    return {
      slug: page.slug,
      locale,
      title: page.title,
      body: page.body,
      publishedAt: page.publishedAt,
      updatedAt: page.updatedAt,
    };
  }
}
