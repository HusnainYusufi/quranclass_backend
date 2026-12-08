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
  type EndObservationBody,
  endObservationSchema,
  escalateSchema,
  type MonitoringEntryView,
  type MonitoringListQuery,
  monitoringListQuerySchema,
  monitoringLogSchema,
  type MonitoringLogView,
  monitoringNotesSchema,
  monitoringPageSchema,
  observerTokenSchema,
  type ObserverTokenView,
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

  /**
   * A fresh hidden, listen-only token for the moderator's own open
   * observation, so a long watch survives a dropped connection.
   */
  @Post(':id/token')
  @HttpCode(200)
  @ApiZodResponse(200, observerTokenSchema)
  refreshToken(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) logId: string,
  ): Promise<ObserverTokenView> {
    return this.moderation.refreshObserverToken(actor, logId);
  }

  @Post(':id/end')
  @HttpCode(200)
  @ApiZodResponse(200, monitoringLogSchema)
  end(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) logId: string,
    @Body({ schema: endObservationSchema }) body: EndObservationBody,
  ): Promise<MonitoringLogView> {
    return this.moderation.endObservation(actor, logId, body?.evaluation);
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
