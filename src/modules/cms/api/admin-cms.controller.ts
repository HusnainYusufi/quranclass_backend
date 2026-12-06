import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { CmsAdminUseCases, type PublishAction } from '../application/cms-admin.use-cases.js';
import {
  type AdminBlogQuery,
  adminBlogQuerySchema,
  blogPageSchema,
  type BlogPostSummary,
  blogPostViewSchema,
  type BlogPostView,
  cmsMediaPageSchema,
  type CmsMediaQuery,
  cmsMediaQuerySchema,
  type CmsMediaView,
  type CreateBlogPostBody,
  createBlogPostSchema,
  type CreateFaqBody,
  createFaqSchema,
  type CreatePageBody,
  createPageSchema,
  type CreateTestimonialBody,
  createTestimonialSchema,
  faqViewSchema,
  type FaqView,
  localeSchema,
  pageViewSchema,
  type PageView,
  testimonialViewSchema,
  type TestimonialView,
  type UpdateBlogPostBody,
  updateBlogPostSchema,
  type UpdateFaqBody,
  updateFaqSchema,
  type UpdatePageBody,
  updatePageSchema,
  type UpdateTestimonialBody,
  updateTestimonialSchema,
} from '../cms.contracts.js';

const id = z.uuid();
const action = z.enum(['publish', 'unpublish', 'archive']);
const optionalLocale = z.object({ locale: localeSchema.optional() });

/** Website content management (PRD §4). */
@ApiTags('admin: cms')
@ApiBearerAuth()
@RequirePermissions(Permission.CmsManage)
@Controller('admin/cms')
export class AdminCmsController {
  constructor(private readonly cms: CmsAdminUseCases) {}

  /** Uploaded CMS images with signed thumbnail and download links. */
  @Get('media')
  @ApiZodResponse(200, cmsMediaPageSchema)
  listMedia(
    @Query({ schema: cmsMediaQuerySchema }) query: CmsMediaQuery,
  ): Promise<Page<CmsMediaView>> {
    return this.cms.listMedia(query);
  }

  @Get('pages')
  @ApiZodResponse(200, z.array(pageViewSchema))
  listPages(
    @Query({ schema: optionalLocale }) query: z.infer<typeof optionalLocale>,
  ): Promise<PageView[]> {
    return this.cms.listPages(query.locale);
  }

  @Get('pages/:id')
  @ApiZodResponse(200, pageViewSchema)
  getPage(@Param('id', { schema: id }) pageId: string): Promise<PageView> {
    return this.cms.getPage(pageId);
  }

  @Post('pages')
  @ApiZodResponse(201, pageViewSchema)
  createPage(
    @CurrentActor() actor: Actor,
    @Body({ schema: createPageSchema }) body: CreatePageBody,
  ): Promise<PageView> {
    return this.cms.createPage(actor, body);
  }

  @Patch('pages/:id')
  @ApiZodResponse(200, pageViewSchema)
  updatePage(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) pageId: string,
    @Body({ schema: updatePageSchema }) body: UpdatePageBody,
  ): Promise<PageView> {
    return this.cms.updatePage(actor, pageId, body);
  }

  @Post('pages/:id/:action')
  @HttpCode(200)
  @ApiZodResponse(200, pageViewSchema)
  setPageStatus(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) pageId: string,
    @Param('action', { schema: action }) change: PublishAction,
  ): Promise<PageView> {
    return this.cms.setPageStatus(actor, pageId, change);
  }

  @Get('blog')
  @ApiZodResponse(200, blogPageSchema)
  listPosts(
    @Query({ schema: adminBlogQuerySchema }) query: AdminBlogQuery,
  ): Promise<Page<BlogPostSummary>> {
    return this.cms.listPosts(query);
  }

  @Get('blog/:id')
  @ApiZodResponse(200, blogPostViewSchema)
  getPost(@Param('id', { schema: id }) postId: string): Promise<BlogPostView> {
    return this.cms.getPost(postId);
  }

  @Post('blog')
  @ApiZodResponse(201, blogPostViewSchema)
  createPost(
    @CurrentActor() actor: Actor,
    @Body({ schema: createBlogPostSchema }) body: CreateBlogPostBody,
  ): Promise<BlogPostView> {
    return this.cms.createPost(actor, body);
  }

  @Patch('blog/:id')
  @ApiZodResponse(200, blogPostViewSchema)
  updatePost(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) postId: string,
    @Body({ schema: updateBlogPostSchema }) body: UpdateBlogPostBody,
  ): Promise<BlogPostView> {
    return this.cms.updatePost(actor, postId, body);
  }

  @Post('blog/:id/:action')
  @HttpCode(200)
  @ApiZodResponse(200, blogPostViewSchema)
  setPostStatus(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) postId: string,
    @Param('action', { schema: action }) change: PublishAction,
  ): Promise<BlogPostView> {
    return this.cms.setPostStatus(actor, postId, change);
  }

  @Get('faqs')
  @ApiZodResponse(200, z.array(faqViewSchema))
  listFaqs(
    @Query({ schema: optionalLocale }) query: z.infer<typeof optionalLocale>,
  ): Promise<FaqView[]> {
    return this.cms.listFaqs(query.locale);
  }

  @Post('faqs')
  @ApiZodResponse(201, faqViewSchema)
  createFaq(
    @CurrentActor() actor: Actor,
    @Body({ schema: createFaqSchema }) body: CreateFaqBody,
  ): Promise<FaqView> {
    return this.cms.createFaq(actor, body);
  }

  @Patch('faqs/:id')
  @ApiZodResponse(200, faqViewSchema)
  updateFaq(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) faqId: string,
    @Body({ schema: updateFaqSchema }) body: UpdateFaqBody,
  ): Promise<FaqView> {
    return this.cms.updateFaq(actor, faqId, body);
  }

  @Delete('faqs/:id')
  @HttpCode(204)
  deleteFaq(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) faqId: string,
  ): Promise<void> {
    return this.cms.deleteFaq(actor, faqId);
  }

  @Get('testimonials')
  @ApiZodResponse(200, z.array(testimonialViewSchema))
  listTestimonials(
    @Query({ schema: optionalLocale }) query: z.infer<typeof optionalLocale>,
  ): Promise<TestimonialView[]> {
    return this.cms.listTestimonials(query.locale);
  }

  @Post('testimonials')
  @ApiZodResponse(201, testimonialViewSchema)
  createTestimonial(
    @CurrentActor() actor: Actor,
    @Body({ schema: createTestimonialSchema }) body: CreateTestimonialBody,
  ): Promise<TestimonialView> {
    return this.cms.createTestimonial(actor, body);
  }

  @Patch('testimonials/:id')
  @ApiZodResponse(200, testimonialViewSchema)
  updateTestimonial(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) testimonialId: string,
    @Body({ schema: updateTestimonialSchema }) body: UpdateTestimonialBody,
  ): Promise<TestimonialView> {
    return this.cms.updateTestimonial(actor, testimonialId, body);
  }

  @Delete('testimonials/:id')
  @HttpCode(204)
  deleteTestimonial(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) testimonialId: string,
  ): Promise<void> {
    return this.cms.deleteTestimonial(actor, testimonialId);
  }
}
