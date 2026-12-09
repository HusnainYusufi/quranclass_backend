import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { InterviewRoomUseCases } from '../application/interview-room.use-cases.js';
import {
  interviewJoinTokenSchema,
  type InterviewJoinTokenView,
  interviewRoomSchema,
  type InterviewRoomView,
} from '../lifecycle.contracts.js';

const id = z.uuid();

/**
 * The in-platform interview room (PRD §6). Open to the applicant, the
 * assigned interviewer and staff who approve Ustads; everyone else gets 404.
 */
@ApiTags('interviews')
@ApiBearerAuth()
@Controller('interviews')
export class InterviewsController {
  constructor(private readonly rooms: InterviewRoomUseCases) {}

  @Get(':id')
  @ApiZodResponse(200, interviewRoomSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) interviewId: string,
  ): Promise<InterviewRoomView> {
    return this.rooms.get(actor, interviewId);
  }

  @Post(':id/join-token')
  @HttpCode(200)
  @ApiZodResponse(200, interviewJoinTokenSchema)
  joinToken(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) interviewId: string,
  ): Promise<InterviewJoinTokenView> {
    return this.rooms.joinToken(actor, interviewId);
  }
}
