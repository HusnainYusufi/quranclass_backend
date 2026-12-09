import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import type { Page } from '../../../common/http/pagination.js';
import {
  type AdminAnnouncementQuery,
  adminAnnouncementQuerySchema,
  announcementPageSchema,
  announcementSchema,
  type AnnouncementView,
  type CreateAnnouncementBody,
  createAnnouncementSchema,
  type UpdateAnnouncementBody,
  updateAnnouncementSchema,
} from '../announcements.contracts.js';
import { AnnouncementUseCases } from '../application/announcement.use-cases.js';

const id = z.uuid();

/** Dashboard announcements, written by content staff (PRD §16). */
@ApiTags('admin: announcements')
@ApiBearerAuth()
@RequirePermissions(Permission.CmsManage)
@Controller('admin/announcements')
export class AdminAnnouncementsController {
  constructor(private readonly announcements: AnnouncementUseCases) {}

  @Get()
  @ApiZodResponse(200, announcementPageSchema)
  list(
    @Query({ schema: adminAnnouncementQuerySchema }) query: AdminAnnouncementQuery,
  ): Promise<Page<AnnouncementView>> {
    return this.announcements.adminList(query);
  }

  @Get(':id')
  @ApiZodResponse(200, announcementSchema)
  get(@Param('id', { schema: id }) announcementId: string): Promise<AnnouncementView> {
    return this.announcements.get(announcementId);
  }

  @Post()
  @Idempotent()
  @ApiZodResponse(201, announcementSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createAnnouncementSchema }) body: CreateAnnouncementBody,
  ): Promise<AnnouncementView> {
    return this.announcements.create(actor, body);
  }

  @Patch(':id')
  @ApiZodResponse(200, announcementSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) announcementId: string,
    @Body({ schema: updateAnnouncementSchema }) body: UpdateAnnouncementBody,
  ): Promise<AnnouncementView> {
    return this.announcements.update(actor, announcementId, body);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @ApiZodResponse(200, announcementSchema)
  publish(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) announcementId: string,
  ): Promise<AnnouncementView> {
    return this.announcements.transition(actor, announcementId, 'publish');
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiZodResponse(200, announcementSchema)
  archive(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) announcementId: string,
  ): Promise<AnnouncementView> {
    return this.announcements.transition(actor, announcementId, 'archive');
  }
}
