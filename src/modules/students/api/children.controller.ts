import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { ChildrenUseCases } from '../application/children.use-cases.js';
import {
  type AddChildBody,
  addChildSchema,
  type ChildResponse,
  childSchema,
  type UpdateChildBody,
  updateChildSchema,
} from '../students.contracts.js';

const childId = z.uuid();

/** A parent's children: add, correct, archive and restore (PRD §5). `:id` is the child's user ID. */
@ApiTags('me')
@ApiBearerAuth()
@RequireRoles(Role.Parent)
@Controller('me/children')
export class ChildrenController {
  constructor(private readonly children: ChildrenUseCases) {}

  @Get()
  @ApiZodResponse(200, z.array(childSchema))
  list(@CurrentActor() actor: Actor): Promise<ChildResponse[]> {
    return this.children.list(actor);
  }

  @Post()
  @ApiZodResponse(201, childSchema)
  add(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Body({ schema: addChildSchema }) body: AddChildBody,
  ): Promise<ChildResponse> {
    return this.children.add(actor, body, client);
  }

  @Patch(':id')
  @ApiZodResponse(200, childSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: childId }) id: string,
    @Body({ schema: updateChildSchema }) body: UpdateChildBody,
  ): Promise<ChildResponse> {
    return this.children.update(actor, id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiZodResponse(200, childSchema)
  archive(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: childId }) id: string,
  ): Promise<ChildResponse> {
    return this.children.archive(actor, id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @ApiZodResponse(200, childSchema)
  restore(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: childId }) id: string,
  ): Promise<ChildResponse> {
    return this.children.restore(actor, id);
  }

  /** The parent stops being this learner's guardian. */
  @Delete(':id/guardian')
  @HttpCode(204)
  unlink(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: childId }) id: string,
  ): Promise<void> {
    return this.children.unlink(actor, id);
  }
}
