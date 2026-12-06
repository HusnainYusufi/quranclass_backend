import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { InboxUseCases } from '../application/inbox.use-cases.js';
import {
  type NotificationListQuery,
  notificationListQuerySchema,
  notificationPageSchema,
  notificationSchema,
  type NotificationView,
  preferencesSchema,
  type PreferencesView,
  readAllSchema,
  unreadCountSchema,
  type UpdatePreferencesBody,
  updatePreferencesSchema,
} from '../notifications.contracts.js';

const id = z.uuid();

/** In-app notifications of the signed-in user (PRD §19). */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly inbox: InboxUseCases) {}

  @Get()
  @ApiZodResponse(200, notificationPageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: notificationListQuerySchema }) query: NotificationListQuery,
  ): Promise<Page<NotificationView>> {
    return this.inbox.list(actor, query);
  }

  @Get('unread-count')
  @ApiZodResponse(200, unreadCountSchema)
  async unreadCount(@CurrentActor() actor: Actor): Promise<{ count: number }> {
    return { count: await this.inbox.unreadCount(actor) };
  }

  @Post('read-all')
  @HttpCode(200)
  @ApiZodResponse(200, readAllSchema)
  async readAll(@CurrentActor() actor: Actor): Promise<{ updated: number }> {
    return { updated: await this.inbox.markAllRead(actor) };
  }

  @Post(':id/read')
  @HttpCode(200)
  @ApiZodResponse(200, notificationSchema)
  read(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) notificationId: string,
  ): Promise<NotificationView> {
    return this.inbox.markRead(actor, notificationId);
  }
}

/** Which channels the user receives notifications on (PRD §19). */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('me/notification-preferences')
export class NotificationPreferencesController {
  constructor(private readonly inbox: InboxUseCases) {}

  @Get()
  @ApiZodResponse(200, preferencesSchema)
  get(@CurrentActor() actor: Actor): Promise<PreferencesView> {
    return this.inbox.preferences(actor);
  }

  @Put()
  @ApiZodResponse(200, preferencesSchema)
  update(
    @CurrentActor() actor: Actor,
    @Body({ schema: updatePreferencesSchema }) body: UpdatePreferencesBody,
  ): Promise<PreferencesView> {
    return this.inbox.updatePreferences(actor, body);
  }
}
