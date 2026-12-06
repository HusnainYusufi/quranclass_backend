import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { RescheduleUseCases } from '../application/reschedule.use-cases.js';
import { rescheduleSchema, type RescheduleView } from '../classes.contracts.js';

const id = z.uuid();
const declineSchema = z.object({ reason: z.string().trim().min(1).max(500).optional() });

/** Answering a proposed new class time; only the other party may accept or decline. */
@ApiTags('classes')
@ApiBearerAuth()
@RequireRoles(Role.Student, Role.Parent, Role.Ustad)
@Controller('reschedule-requests')
export class RescheduleRequestsController {
  constructor(private readonly reschedules: RescheduleUseCases) {}

  @Post(':id/accept')
  @HttpCode(200)
  @ApiZodResponse(200, rescheduleSchema)
  accept(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) requestId: string,
  ): Promise<RescheduleView> {
    return this.reschedules.accept(actor, requestId);
  }

  @Post(':id/decline')
  @HttpCode(200)
  @ApiZodResponse(200, rescheduleSchema)
  decline(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) requestId: string,
    @Body({ schema: declineSchema }) body: z.infer<typeof declineSchema>,
  ): Promise<RescheduleView> {
    return this.reschedules.decline(actor, requestId, body.reason);
  }

  /** The requester withdraws their own request. */
  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodResponse(200, rescheduleSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) requestId: string,
  ): Promise<RescheduleView> {
    return this.reschedules.cancel(actor, requestId);
  }
}
