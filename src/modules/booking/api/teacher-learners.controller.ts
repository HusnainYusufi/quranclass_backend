import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type Actor, CurrentActor, RequireRoles, Role } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { TeacherLearnersQueries } from '../application/teacher-learners.queries.js';
import { teacherLearnerListSchema, type TeacherLearnerView } from '../booking.contracts.js';

/** The Ustad workspace's learner list. */
@ApiTags('me')
@ApiBearerAuth()
@RequireRoles(Role.Ustad)
@Controller('me/students')
export class TeacherLearnersController {
  constructor(private readonly learners: TeacherLearnersQueries) {}

  /**
   * Distinct learners with a confirmed, past-due, completed or cancelled
   * booking with the calling Ustad: current ones first, by next class.
   */
  @Get()
  @ApiZodResponse(200, teacherLearnerListSchema)
  list(@CurrentActor() actor: Actor): Promise<{ items: TeacherLearnerView[] }> {
    return this.learners.list(actor);
  }
}
