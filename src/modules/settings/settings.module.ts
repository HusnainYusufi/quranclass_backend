import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { AdminSettingsController } from './api/admin-settings.controller.js';
import { PublicSettingsController } from './api/public-settings.controller.js';
import { SettingsFacade } from './settings.facade.js';

@Module({
  imports: [AuditModule],
  controllers: [AdminSettingsController, PublicSettingsController],
  providers: [SettingsFacade],
  exports: [SettingsFacade],
})
export class SettingsModule {}
