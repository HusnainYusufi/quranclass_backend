import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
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
import { AdminSessionsUseCases } from '../application/admin-sessions.use-cases.js';
import { ModerationUseCases } from '../application/moderation.use-cases.js';
import {
  escalateSchema,
  type MonitoringEntryView,
  type MonitoringListQuery,
  monitoringListQuerySchema,
  monitoringLogSchema,
  type MonitoringLogView,
  monitoringNotesSchema,
  monitoringPageSchema,
  ticketRefSchema,
  type TicketRef,
} from '../classes.contracts.js';

const id = z.uuid();

/** Observation history, and a moderator's own observations: notes, ending, and safeguarding escalation. */
@ApiTags('admin: classes')
@ApiBearerAuth()
@RequirePermissions(Permission.ClassesMonitor)
@Controller('admin/monitoring')
export class AdminMonitoringController {
  constructor(
    private readonly moderation: ModerationUseCases,
    private readonly sessions: AdminSessionsUseCases,
  ) {}

  /** Observation history and escalations across moderators, newest first. */
  @Get()
  @ApiZodResponse(200, monitoringPageSchema)
  list(
    @Query({ schema: monitoringListQuerySchema }) query: MonitoringListQuery,
  ): Promise<Page<MonitoringEntryView>> {
    return this.sessions.monitoringLogs(query);
  }

  @Post(':id/notes')
  @HttpCode(200)
  @ApiZodResponse(200, monitoringLogSchema)
  notes(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) logId: string,
    @Body({ schema: monitoringNotesSchema }) body: z.infer<typeof monitoringNotesSchema>,
  ): Promise<MonitoringLogView> {
    return this.moderation.saveNotes(actor, logId, body.notes);
  }

  @Post(':id/end')
  @HttpCode(200)
  @ApiZodResponse(200, monitoringLogSchema)
  end(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) logId: string,
  ): Promise<MonitoringLogView> {
    return this.moderation.endObservation(actor, logId);
  }

  /** Opens an urgent, staff-only child-safety ticket about the observed class. */
  @Post(':id/escalate')
  @ApiZodResponse(201, ticketRefSchema)
  escalate(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) logId: string,
    @Body({ schema: escalateSchema }) body: z.infer<typeof escalateSchema>,
  ): Promise<TicketRef> {
    return this.moderation.escalate(actor, logId, body.summary);
  }
}
