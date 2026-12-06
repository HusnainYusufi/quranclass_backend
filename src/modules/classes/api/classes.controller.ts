import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { JoinUseCase } from '../application/join.use-case.js';
import { ModerationUseCases } from '../application/moderation.use-cases.js';
import { ParticipantQueries } from '../application/participant.queries.js';
import { QualityUseCases } from '../application/quality.use-cases.js';
import { RescheduleUseCases } from '../application/reschedule.use-cases.js';
import {
  type CalendarQuery,
  calendarQuerySchema,
  joinTokenSchema,
  type JoinTokenView,
  type ProposeRescheduleBody,
  proposeRescheduleSchema,
  qualityAcceptedSchema,
  type QualityBatch,
  qualityBatchSchema,
  type ReportBody,
  reportSchema,
  rescheduleSchema,
  type RescheduleView,
  sessionListSchema,
  sessionSchema,
  type SessionView,
  ticketRefSchema,
  type TicketRef,
  type UpcomingQuery,
  upcomingQuerySchema,
} from '../classes.contracts.js';

const id = z.uuid();

/** Classes for their Ustad, learner and guardians (PRD §10, §27: /classes/upcoming, /classes/:id/join-token). */
@ApiTags('classes')
@ApiBearerAuth()
@RequireRoles(Role.Student, Role.Parent, Role.Ustad)
@Controller('classes')
export class ClassesController {
  constructor(
    private readonly queries: ParticipantQueries,
    private readonly join: JoinUseCase,
    private readonly quality: QualityUseCases,
    private readonly reschedules: RescheduleUseCases,
    private readonly moderation: ModerationUseCases,
  ) {}

  @Get('upcoming')
  @ApiZodResponse(200, sessionListSchema)
  async upcoming(
    @CurrentActor() actor: Actor,
    @Query({ schema: upcomingQuerySchema }) query: UpcomingQuery,
  ): Promise<{ items: SessionView[] }> {
    return { items: await this.queries.upcoming(actor, query) };
  }

  /** Calendar: every class in a range of up to 62 days. */
  @Get()
  @ApiZodResponse(200, sessionListSchema)
  async calendar(
    @CurrentActor() actor: Actor,
    @Query({ schema: calendarQuerySchema }) query: CalendarQuery,
  ): Promise<{ items: SessionView[] }> {
    return { items: await this.queries.calendar(actor, query) };
  }

  @Get(':id')
  @ApiZodResponse(200, sessionSchema)
  detail(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<SessionView> {
    return this.queries.detail(actor, sessionId);
  }

  /** A 10-minute LiveKit token for this class's room, while the room is open. */
  @Post(':id/join-token')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiZodResponse(200, joinTokenSchema)
  joinToken(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<JoinTokenView> {
    return this.join.joinToken(actor, sessionId);
  }

  /** Call quality samples from the classroom client, every 10 s, sent in batches. */
  @Post(':id/quality')
  @HttpCode(202)
  @Throttle({ default: { ttl: 60_000, limit: 12 } })
  @ApiZodResponse(202, qualityAcceptedSchema)
  async recordQuality(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: qualityBatchSchema }) body: QualityBatch,
  ): Promise<{ accepted: number }> {
    return { accepted: await this.quality.record(actor, sessionId, body) };
  }

  @Get(':id/reschedules')
  @ApiZodResponse(200, z.object({ items: z.array(rescheduleSchema) }))
  async reschedulesOf(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<{ items: RescheduleView[] }> {
    return { items: await this.reschedules.list(actor, sessionId) };
  }

  /** Propose a new time: a move for a scheduled class, a replacement for a missed one. */
  @Post(':id/reschedules')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiZodResponse(201, rescheduleSchema)
  propose(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: proposeRescheduleSchema }) body: ProposeRescheduleBody,
  ): Promise<RescheduleView> {
    return this.reschedules.propose(actor, sessionId, body);
  }

  /** The report button: opens a support ticket about this class (child safety is urgent). */
  @Post(':id/report')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiZodResponse(201, ticketRefSchema)
  report(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: reportSchema }) body: ReportBody,
  ): Promise<TicketRef> {
    return this.moderation.report(actor, sessionId, body);
  }
}
