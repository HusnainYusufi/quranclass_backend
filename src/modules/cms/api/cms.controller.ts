import { Controller, Get, Param, Query, Redirect, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { CmsQueries } from '../application/cms.queries.js';
import {
  blogPageSchema,
  type BlogPostSummary,
  blogPostViewSchema,
  type BlogPostView,
  type BlogQuery,
  blogQuerySchema,
  faqViewSchema,
  type FaqView,
  type LocaleQuery,
  localeQuerySchema,
  type PageIndexQuery,
  pageIndexQuerySchema,
  type PageSummary,
  pageSummarySchema,
  pageViewSchema,
  type PageView,
  slugSchema,
  testimonialViewSchema,
  type TestimonialView,
} from '../cms.contracts.js';

/** Public website content (PRD §4). Only published items are served. */
@ApiTags('cms')
@Public()
@Controller('cms')
export class CmsController {
  constructor(private readonly cms: CmsQueries) {}

  @Get('pages')
  @ApiZodResponse(200, z.array(pageSummarySchema))
  pages(@Query({ schema: pageIndexQuerySchema }) query: PageIndexQuery): Promise<PageSummary[]> {
    return this.cms.pages(query.locale);
  }

  @Get('pages/:slug')
  @ApiZodResponse(200, pageViewSchema)
  page(
    @Param('slug', { schema: slugSchema }) slug: string,
    @Query({ schema: localeQuerySchema }) query: LocaleQuery,
  ): Promise<PageView> {
    return this.cms.page(slug, query.locale);
  }

  @Get('blog')
  @ApiZodResponse(200, blogPageSchema)
  blog(@Query({ schema: blogQuerySchema }) query: BlogQuery): Promise<Page<BlogPostSummary>> {
    return this.cms.blog(query);
  }

  @Get('blog/:slug')
  @ApiZodResponse(200, blogPostViewSchema)
  post(
    @Param('slug', { schema: slugSchema }) slug: string,
    @Query({ schema: localeQuerySchema }) query: LocaleQuery,
  ): Promise<BlogPostView> {
    return this.cms.blogPost(slug, query.locale);
  }

  @Get('faqs')
  @ApiZodResponse(200, z.array(faqViewSchema))
  faqs(@Query({ schema: localeQuerySchema }) query: LocaleQuery): Promise<FaqView[]> {
    return this.cms.faqs(query.locale);
  }

  @Get('testimonials')
  @ApiZodResponse(200, z.array(testimonialViewSchema))
  testimonials(
    @Query({ schema: localeQuerySchema }) query: LocaleQuery,
  ): Promise<TestimonialView[]> {
    return this.cms.testimonials(query.locale);
  }

  /** Stable image link for website content; redirects to a short-lived storage URL. */
  @Get('media/:fileId')
  @SkipThrottle()
  @Redirect()
  async media(
    @Param('fileId', { schema: z.uuid() }) fileId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ url: string; statusCode: number }> {
    response.setHeader('Cache-Control', 'public, max-age=300');
    return { url: await this.cms.mediaUrl(fileId), statusCode: 302 };
  }
}
