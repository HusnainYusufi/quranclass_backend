import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequireAnyPermission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { AdminSessionsUseCases } from '../application/admin-sessions.use-cases.js';
import { ChatUseCases } from '../application/chat.use-cases.js';
import { ModerationUseCases } from '../application/moderation.use-cases.js';
import { QualityUseCases } from '../application/quality.use-cases.js';
import {
  type AdminSessionDetail,
  adminSessionDetailSchema,
  type AdminSessionListQuery,
  adminSessionListQuerySchema,
  adminSessionPageSchema,
  adminSessionSchema,
  type AdminSessionView,
  chatListSchema,
  type ChatMessageView,
  liveBoardSchema,
  type LiveBoardView,
  observerTokenSchema,
  type ObserverTokenView,
  observeSchema,
  qualitySummarySchema,
  type QualitySummary,
  type ResolveBody,
  resolveSchema,
  terminateSchema,
} from '../classes.contracts.js';

const id = z.uuid();

/** Live board, observation, emergency end, and session administration (PRD §11, §12). */
@ApiTags('admin: classes')
@ApiBearerAuth()
@Controller('admin/classes')
export class AdminClassesController {
  constructor(
    private readonly moderation: ModerationUseCases,
    private readonly sessions: AdminSessionsUseCases,
    private readonly quality: QualityUseCases,
    private readonly chat: ChatUseCases,
  ) {}

  /** Waiting, live, upcoming and missed classes; poll every `refreshSeconds`. */
  @Get('live')
  @SkipThrottle()
  @RequirePermissions(Permission.ClassesMonitor)
  @ApiZodResponse(200, liveBoardSchema)
  liveBoard(): Promise<LiveBoardView> {
    return this.moderation.liveBoard();
  }

  /** Sessions explorer: bookings staff and moderators both read it; changes stay with bookings.manage. */
  @Get()
  @RequireAnyPermission(Permission.BookingsManage, Permission.ClassesMonitor)
  @ApiZodResponse(200, adminSessionPageSchema)
  list(
    @Query({ schema: adminSessionListQuerySchema }) query: AdminSessionListQuery,
  ): Promise<Page<AdminSessionView>> {
    return this.sessions.list(query);
  }

  @Get(':id')
  @RequireAnyPermission(Permission.BookingsManage, Permission.ClassesMonitor)
  @ApiZodResponse(200, adminSessionDetailSchema)
  detail(@Param('id', { schema: id }) sessionId: string): Promise<AdminSessionDetail> {
    return this.sessions.detail(sessionId);
  }

  @Get(':id/quality')
  @RequireAnyPermission(Permission.BookingsManage, Permission.ClassesMonitor)
  @ApiZodResponse(200, qualitySummarySchema)
  qualitySummary(@Param('id', { schema: id }) sessionId: string): Promise<QualitySummary> {
    return this.quality.summary(sessionId);
  }

  /** The class chat log, for moderators observing or reviewing a class (PRD §11). */
  @Get(':id/chat')
  @RequirePermissions(Permission.ClassesMonitor)
  @ApiZodResponse(200, chatListSchema)
  async chatLog(
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<{ items: ChatMessageView[] }> {
    return { items: await this.chat.adminList(sessionId) };
  }

  /** Listen-only, hidden observation. The reason is logged and audited before the token is issued. */
  @Post(':id/observe')
  @HttpCode(200)
  @RequirePermissions(Permission.ClassesMonitor)
  @ApiZodResponse(200, observerTokenSchema)
  observe(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: observeSchema }) body: z.infer<typeof observeSchema>,
  ): Promise<ObserverTokenView> {
    return this.moderation.observe(actor, sessionId, body.reason);
  }

  /** Emergency end: closes the room; the session goes to review. */
  @Post(':id/terminate')
  @HttpCode(204)
  @RequirePermissions(Permission.ClassesTerminate)
  terminate(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: terminateSchema }) body: z.infer<typeof terminateSchema>,
  ): Promise<void> {
    return this.moderation.terminate(actor, sessionId, body.reason);
  }

  /** Decide a session under review, both-absent or interrupted. */
  @Post(':id/resolve')
  @HttpCode(200)
  @RequirePermissions(Permission.BookingsManage)
  @ApiZodResponse(200, adminSessionSchema)
  resolve(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: resolveSchema }) body: ResolveBody,
  ): Promise<AdminSessionView> {
    return this.sessions.resolve(actor, sessionId, body);
  }
}
