import { Controller, Get, Param, Query, Redirect, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { CatalogQueries } from '../application/catalog.queries.js';
import {
  type CatalogQuery,
  catalogQuerySchema,
  type TeacherCard,
  teacherCardPageSchema,
  type TeacherPublicProfile,
  teacherPublicProfileSchema,
} from '../teachers.contracts.js';

/** Public marketplace (PRD §7, §27: GET /api/v1/teachers). */
@ApiTags('teachers')
@Public()
@Controller('teachers')
export class TeacherCatalogController {
  constructor(private readonly catalog: CatalogQueries) {}

  @Get()
  @ApiZodResponse(200, teacherCardPageSchema)
  list(@Query({ schema: catalogQuerySchema }) query: CatalogQuery): Promise<Page<TeacherCard>> {
    return this.catalog.list(query);
  }

  @Get(':id')
  @ApiZodResponse(200, teacherPublicProfileSchema)
  get(@Param('id', { schema: z.uuid() }) id: string): Promise<TeacherPublicProfile> {
    return this.catalog.get(id);
  }

  /** Stable photo link that redirects to a short-lived storage URL. */
  @Get(':id/photo')
  @SkipThrottle()
  @Redirect()
  async photo(
    @Param('id', { schema: z.uuid() }) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ url: string; statusCode: number }> {
    response.setHeader('Cache-Control', 'public, max-age=600');
    return { url: await this.catalog.mediaUrl(id, 'photo'), statusCode: 302 };
  }

  @Get(':id/intro-video')
  @Redirect()
  async introVideo(
    @Param('id', { schema: z.uuid() }) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ url: string; statusCode: number }> {
    response.setHeader('Cache-Control', 'private, max-age=600');
    return { url: await this.catalog.mediaUrl(id, 'intro-video'), statusCode: 302 };
  }
}
