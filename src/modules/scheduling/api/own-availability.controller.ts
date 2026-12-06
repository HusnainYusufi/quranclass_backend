import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { AvailabilityUseCases } from '../application/availability.use-cases.js';
import {
  availabilitySchema,
  type AvailabilityView,
  type CreateExceptionBody,
  createExceptionSchema,
  exceptionSchema,
  type ExceptionView,
  type PutAvailabilityBody,
  putAvailabilitySchema,
} from '../scheduling.contracts.js';

/** The Ustad's weekly teaching windows and time off (PRD §8). */
@ApiTags('me: availability')
@ApiBearerAuth()
@RequireRoles(Role.Ustad)
@Controller('me/availability')
export class OwnAvailabilityController {
  constructor(private readonly availability: AvailabilityUseCases) {}

  @Get()
  @ApiZodResponse(200, availabilitySchema)
  get(@CurrentActor() actor: Actor): Promise<AvailabilityView> {
    return this.availability.get(actor);
  }

  @Put()
  @ApiZodResponse(200, availabilitySchema)
  replace(
    @CurrentActor() actor: Actor,
    @Body({ schema: putAvailabilitySchema }) body: PutAvailabilityBody,
  ): Promise<AvailabilityView> {
    return this.availability.replace(actor, body);
  }

  @Get('exceptions')
  @ApiZodResponse(200, z.array(exceptionSchema))
  listExceptions(@CurrentActor() actor: Actor): Promise<ExceptionView[]> {
    return this.availability.listExceptions(actor);
  }

  @Post('exceptions')
  @ApiZodResponse(201, exceptionSchema)
  addException(
    @CurrentActor() actor: Actor,
    @Body({ schema: createExceptionSchema }) body: CreateExceptionBody,
  ): Promise<ExceptionView> {
    return this.availability.addException(actor, body);
  }

  @Delete('exceptions/:id')
  @HttpCode(204)
  async removeException(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) exceptionId: string,
  ): Promise<void> {
    await this.availability.removeException(actor, exceptionId);
  }
}
