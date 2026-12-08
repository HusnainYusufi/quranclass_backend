import { Controller, Get, Header } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { SettingsFacade } from '../settings.facade.js';

export const publicSiteSettingsSchema = z.object({
  /** Reviews and ratings are switched on (PRD §21); off hides every review surface. */
  reviewsEnabled: z.boolean(),
  /** Free trial classes are offered (PRD §8). */
  trialEnabled: z.boolean(),
});

export type PublicSiteSettings = z.infer<typeof publicSiteSettingsSchema>;

/**
 * The few switches the public website needs to render honestly, for example
 * not to show a reviews section while reviews are off. Nothing sensitive.
 */
@ApiTags('settings')
@Public()
@Controller('settings')
export class PublicSettingsController {
  constructor(private readonly settings: SettingsFacade) {}

  @Get('public')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiZodResponse(200, publicSiteSettingsSchema)
  async site(): Promise<PublicSiteSettings> {
    const [reviewsEnabled, trialEnabled] = await Promise.all([
      this.settings.isEnabled('reviews'),
      this.settings.get('trial.enabled'),
    ]);
    return { reviewsEnabled, trialEnabled };
  }
}
