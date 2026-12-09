import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import { LearnerTimeOffUseCases } from '../application/learner-time-off.use-cases.js';
import {
  type CreateLearnerTimeOffBody,
  createLearnerTimeOffSchema,
  learnerTimeOffCreatedSchema,
  type LearnerTimeOffCreatedView,
  learnerTimeOffListSchema,
  type LearnerTimeOffView,
} from '../scheduling.contracts.js';

const id = { schema: z.uuid() };

/** A learner's days off (PRD §8), managed by the learner or a guardian. */
@ApiTags('students: time off')
@ApiBearerAuth()
@Controller('students/:studentId/time-off')
export class LearnerTimeOffController {
  constructor(private readonly timeOff: LearnerTimeOffUseCases) {}

  @Get()
  @ApiZodResponse(200, learnerTimeOffListSchema)
  async list(
    @CurrentActor() actor: Actor,
    @Param('studentId', id) studentId: string,
  ): Promise<{ items: LearnerTimeOffView[] }> {
    return { items: await this.timeOff.list(actor, studentId) };
  }

  /** Adds days off; returns the booked classes inside them, to move. */
  @Post()
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, learnerTimeOffCreatedSchema)
  add(
    @CurrentActor() actor: Actor,
    @Param('studentId', id) studentId: string,
    @Body({ schema: createLearnerTimeOffSchema }) body: CreateLearnerTimeOffBody,
  ): Promise<LearnerTimeOffCreatedView> {
    return this.timeOff.add(actor, studentId, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentActor() actor: Actor,
    @Param('studentId', id) studentId: string,
    @Param('id', id) timeOffId: string,
  ): Promise<void> {
    await this.timeOff.remove(actor, studentId, timeOffId);
  }
}
