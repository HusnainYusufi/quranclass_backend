import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  CurrentActor,
  Permission,
  RequirePermissions,
  type Actor,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type FeatureFlagView, type SettingView, SettingsFacade } from '../settings.facade.js';

const settingSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  defaultValue: z.unknown(),
  isDefault: z.boolean(),
  description: z.string(),
});
const flagSchema = z.object({
  key: z.string(),
  enabled: z.boolean(),
  isDefault: z.boolean(),
  description: z.string(),
});
const keySchema = z.string().regex(/^[a-zA-Z][\w.]{0,99}$/);
const setSettingSchema = z.strictObject({ value: z.unknown() });
const setFlagSchema = z.strictObject({ enabled: z.boolean() });

@ApiTags('admin: settings')
@ApiBearerAuth()
@RequirePermissions(Permission.SettingsManage)
@Controller('admin')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsFacade) {}

  @Get('settings')
  @ApiZodResponse(200, z.array(settingSchema))
  list(): Promise<SettingView[]> {
    return this.settings.listSettings();
  }

  @Put('settings/:key')
  @ApiZodResponse(200, settingSchema)
  set(
    @CurrentActor() actor: Actor,
    @Param('key', { schema: keySchema }) key: string,
    @Body({ schema: setSettingSchema }) body: z.infer<typeof setSettingSchema>,
  ): Promise<SettingView> {
    return this.settings.setSetting(key, body.value, actor.userId);
  }

  @Get('feature-flags')
  @ApiZodResponse(200, z.array(flagSchema))
  listFlags(): Promise<FeatureFlagView[]> {
    return this.settings.listFlags();
  }

  @Put('feature-flags/:key')
  @ApiZodResponse(200, flagSchema)
  setFlag(
    @CurrentActor() actor: Actor,
    @Param('key', { schema: keySchema }) key: string,
    @Body({ schema: setFlagSchema }) body: z.infer<typeof setFlagSchema>,
  ): Promise<FeatureFlagView> {
    return this.settings.setFlag(key, body.enabled, actor.userId);
  }
}
