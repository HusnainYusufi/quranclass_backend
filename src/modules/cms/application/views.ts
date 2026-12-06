import type { BlogPost, CmsPage, Faq, Testimonial } from '../../../generated/prisma/client.js';
import type {
  BlogPostSummary,
  BlogPostView,
  FaqView,
  PageView,
  TestimonialView,
} from '../cms.contracts.js';

export function toPageView(page: CmsPage): PageView {
  return {
    id: page.id,
    slug: page.slug,
    locale: page.locale,
    title: page.title,
    body: page.body,
    seoTitle: page.seoTitle,
    seoDescription: page.seoDescription,
    status: page.status,
    publishedAt: page.publishedAt?.toISOString() ?? null,
    updatedAt: page.updatedAt.toISOString(),
  };
}

export function toBlogPostView(post: BlogPost, apiPublicUrl: string): BlogPostView {
  return { ...toBlogPostSummary(post, apiPublicUrl), body: post.body };
}

export function toBlogPostSummary(post: BlogPost, apiPublicUrl: string): BlogPostSummary {
  return {
    id: post.id,
    slug: post.slug,
    locale: post.locale,
    title: post.title,
    excerpt: post.excerpt,
    coverUrl: post.coverFileId ? mediaUrl(apiPublicUrl, post.coverFileId) : null,
    authorName: post.authorName,
    tags: post.tags,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    status: post.status,
    publishedAt: post.publishedAt?.toISOString() ?? null,
    updatedAt: post.updatedAt.toISOString(),
  };
}

export function toFaqView(faq: Faq): FaqView {
  return {
    id: faq.id,
    locale: faq.locale,
    category: faq.category,
    question: faq.question,
    answer: faq.answer,
    sortOrder: faq.sortOrder,
    published: faq.published,
  };
}

export function toTestimonialView(testimonial: Testimonial): TestimonialView {
  return {
    id: testimonial.id,
    locale: testimonial.locale,
    authorName: testimonial.authorName,
    authorRole: testimonial.authorRole,
    quote: testimonial.quote,
    sortOrder: testimonial.sortOrder,
    published: testimonial.published,
  };
}

/** Stable public link that redirects to a short-lived storage URL. */
export function mediaUrl(apiPublicUrl: string, fileId: string): string {
  return `${apiPublicUrl}/api/v1/cms/media/${fileId}`;
}
