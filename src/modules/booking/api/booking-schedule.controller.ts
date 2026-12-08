import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import { AgreementPreviewUseCases } from '../application/agreement-preview.use-cases.js';
import { ScheduleChangeUseCases } from '../application/schedule-change.use-cases.js';
import {
  type AgreementPreviewBody,
  agreementPreviewBodySchema,
  agreementPreviewSchema,
  type AgreementPreviewView,
  type DeclineScheduleChangeBody,
  declineScheduleChangeSchema,
  type ProposeScheduleChangeBody,
  proposeScheduleChangeSchema,
  scheduleChangeListSchema,
  scheduleChangeSchema,
  type ScheduleChangeView,
} from '../schedule.contracts.js';

const id = { schema: z.uuid() };

/**
 * Agreement previews and weekly schedule changes (PRD §8). Registered
 * before BookingsController so literal paths are not read as booking IDs.
 */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingScheduleController {
  constructor(
    private readonly previews: AgreementPreviewUseCases,
    private readonly changes: ScheduleChangeUseCases,
  ) {}

  /** The agreement a request would lead to, with today's version and wording. Nothing is stored. */
  @Post('agreement-preview')
  @HttpCode(200)
  @RequireRoles(Role.Student, Role.Parent)
  @ApiZodResponse(200, agreementPreviewSchema)
  previewNew(
    @CurrentActor() actor: Actor,
    @Body({ schema: agreementPreviewBodySchema }) body: AgreementPreviewBody,
  ): Promise<AgreementPreviewView> {
    return this.previews.forNewRequest(actor, body);
  }

  /** What accepting this pending request now would create; the Ustad reads it before accepting. */
  @Get('requests/:id/agreement-preview')
  @ApiZodResponse(200, agreementPreviewSchema)
  previewRequest(
    @CurrentActor() actor: Actor,
    @Param('id', id) requestId: string,
  ): Promise<AgreementPreviewView> {
    return this.previews.forRequest(actor, requestId);
  }

  @Get(':id/schedule-changes')
  @ApiZodResponse(200, scheduleChangeListSchema)
  async listChanges(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
  ): Promise<{ items: ScheduleChangeView[] }> {
    return { items: await this.changes.list(actor, bookingId) };
  }

  /** Proposes new weekly times from a date on; the other party accepts or declines. */
  @Post(':id/schedule-changes')
  @Idempotent()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiZodResponse(201, scheduleChangeSchema)
  propose(
    @CurrentActor() actor: Actor,
    @Param('id', id) bookingId: string,
    @Body({ schema: proposeScheduleChangeSchema }) body: ProposeScheduleChangeBody,
  ): Promise<ScheduleChangeView> {
    return this.changes.propose(actor, bookingId, body);
  }

  @Post('schedule-changes/:id/accept')
  @HttpCode(200)
  @ApiZodResponse(200, scheduleChangeSchema)
  accept(
    @CurrentActor() actor: Actor,
    @Param('id', id) changeId: string,
  ): Promise<ScheduleChangeView> {
    return this.changes.accept(actor, changeId);
  }

  @Post('schedule-changes/:id/decline')
  @HttpCode(200)
  @ApiZodResponse(200, scheduleChangeSchema)
  decline(
    @CurrentActor() actor: Actor,
    @Param('id', id) changeId: string,
    @Body({ schema: declineScheduleChangeSchema }) body: DeclineScheduleChangeBody,
  ): Promise<ScheduleChangeView> {
    return this.changes.decline(actor, changeId, body);
  }

  @Post('schedule-changes/:id/withdraw')
  @HttpCode(200)
  @ApiZodResponse(200, scheduleChangeSchema)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', id) changeId: string,
  ): Promise<ScheduleChangeView> {
    return this.changes.withdraw(actor, changeId);
  }
}
