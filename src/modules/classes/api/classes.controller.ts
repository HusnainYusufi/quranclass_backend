import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import { ChatUseCases } from '../application/chat.use-cases.js';
import { JoinUseCase } from '../application/join.use-case.js';
import { LiveClassUseCases } from '../application/live-class.use-cases.js';
import { ModerationUseCases } from '../application/moderation.use-cases.js';
import { ParticipantQueries } from '../application/participant.queries.js';
import { QualityUseCases } from '../application/quality.use-cases.js';
import { RescheduleUseCases } from '../application/reschedule.use-cases.js';
import {
  type CalendarQuery,
  calendarQuerySchema,
  chatListSchema,
  chatMessageSchema,
  type ChatMessageView,
  type ChatSendBody,
  chatSendSchema,
  type DisputeBody,
  disputeSchema,
  type EndClassBody,
  endClassSchema,
  type JoinAttemptBody,
  joinAttemptSchema,
  networkTestSchema,
  type NetworkTestView,
  type PresencePingBody,
  presencePingSchema,
  type ReadingPositionInput,
  readingPositionInputSchema,
  readingPositionResponseSchema,
  readingPositionSchema,
  type ReadingPositionView,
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
    private readonly live: LiveClassUseCases,
    private readonly chat: ChatUseCases,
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

  /** A short token for the pre-join network check, in a throwaway room (never attendance). */
  @Post(':id/network-test')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @ApiZodResponse(200, networkTestSchema)
  networkTest(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<NetworkTestView> {
    return this.live.networkTest(actor, sessionId);
  }

  /** One tap on Join: how long it took and over which path (join P95, TURN share). */
  @Post(':id/join-attempts')
  @HttpCode(202)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiZodResponse(202, z.object({ accepted: z.boolean() }))
  async joinAttempt(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: joinAttemptSchema }) body: JoinAttemptBody,
  ): Promise<{ accepted: boolean }> {
    await this.live.recordJoinAttempt(actor, sessionId, body);
    return { accepted: true };
  }

  /** The classroom's heartbeat while connected (every 30 s); a second attendance source. */
  @Post(':id/presence')
  @HttpCode(202)
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @ApiZodResponse(202, z.object({ accepted: z.boolean() }))
  async presence(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: presencePingSchema }) body: PresencePingBody,
  ): Promise<{ accepted: boolean }> {
    return { accepted: await this.live.presence(actor, sessionId, body) };
  }

  /** The Ustad ends the class for everyone; a reason is needed before the scheduled end. */
  @Post(':id/end')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiZodResponse(200, z.object({ status: sessionSchema.shape.status, finalized: z.boolean() }))
  end(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: endClassSchema }) body: EndClassBody,
  ): Promise<{ status: SessionView['status']; finalized: boolean }> {
    return this.live.endClass(actor, sessionId, body);
  }

  /** Where the Ustad is in the lesson (a reference, never text); null until set. */
  @Get(':id/reading-position')
  @ApiZodResponse(200, readingPositionResponseSchema)
  async readingPosition(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<{ position: ReadingPositionView | null }> {
    return { position: await this.live.readingPosition(actor, sessionId) };
  }

  /** The Ustad moves the shared reading position; the learner's reader follows live. */
  @Put(':id/reading-position')
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @ApiZodResponse(200, readingPositionSchema)
  setReadingPosition(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: readingPositionInputSchema }) body: ReadingPositionInput,
  ): Promise<ReadingPositionView> {
    return this.live.setReadingPosition(actor, sessionId, body);
  }

  /** The class chat so far (text only), oldest first. */
  @Get(':id/chat')
  @ApiZodResponse(200, chatListSchema)
  async chatHistory(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
  ): Promise<{ items: ChatMessageView[] }> {
    return { items: await this.chat.list(actor, sessionId) };
  }

  /** Sends a chat message: checked, logged for moderators, then delivered into the room. */
  @Post(':id/chat')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiZodResponse(201, chatMessageSchema)
  sendChat(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: chatSendSchema }) body: ChatSendBody,
  ): Promise<ChatMessageView> {
    return this.chat.send(actor, sessionId, body);
  }

  /** Disputes a final outcome (within classes.disputeWindowHours): staff review the class. */
  @Post(':id/dispute')
  @Idempotent()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiZodResponse(201, ticketRefSchema)
  dispute(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) sessionId: string,
    @Body({ schema: disputeSchema }) body: DisputeBody,
  ): Promise<TicketRef> {
    return this.live.dispute(actor, sessionId, body);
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
