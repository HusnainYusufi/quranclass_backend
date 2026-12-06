import { Body, Controller, Get, Post } from '@nestjs/common';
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
} from '../students.contracts.js';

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
}
