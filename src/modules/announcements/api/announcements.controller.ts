import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import {
  myAnnouncementListSchema,
  type MyAnnouncementQuery,
  myAnnouncementQuerySchema,
  type MyAnnouncementView,
} from '../announcements.contracts.js';
import { AnnouncementUseCases } from '../application/announcement.use-cases.js';

/** The announcements meant for the signed-in user's roles, in their language. */
@ApiTags('announcements')
@ApiBearerAuth()
@Controller('me/announcements')
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementUseCases) {}

  @Get()
  @ApiZodResponse(200, myAnnouncementListSchema)
  mine(
    @CurrentActor() actor: Actor,
    @Query({ schema: myAnnouncementQuerySchema }) query: MyAnnouncementQuery,
  ): Promise<{ items: MyAnnouncementView[] }> {
    return this.announcements.mine(actor, query);
  }
}
