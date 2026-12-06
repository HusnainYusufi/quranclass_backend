import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { SettingsFacade } from '../../settings/index.js';
import { type InterviewScoringView, interviewScoringViewSchema } from '../teachers.contracts.js';

/**
 * Read-only interview scoring (setting `teachers.interviewScoring`), so
 * reviewers and interviewers preview scores and ranks with the real weights.
 * Changing it stays with settings.manage (`PUT /admin/settings/:key`).
 */
@ApiTags('admin: interviews')
@ApiBearerAuth()
@RequireAnyPermission(
  Permission.TeacherApplicationsReview,
  Permission.InterviewsManage,
  Permission.TeachersApprove,
  Permission.SettingsManage,
)
@Controller('admin/interview-scoring')
export class AdminInterviewScoringController {
  constructor(private readonly settings: SettingsFacade) {}

  @Get()
  @ApiZodResponse(200, interviewScoringViewSchema)
  async get(): Promise<InterviewScoringView> {
    const scoring = await this.settings.get('teachers.interviewScoring');
    return { weights: { ...scoring.weights }, thresholds: { ...scoring.thresholds } };
  }
}
