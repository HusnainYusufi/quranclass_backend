import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { SettingsModule } from '../settings/index.js';
import { AdminPackagesController, PackagesController } from './api/packages.controller.js';
import { PackagesUseCases } from './application/packages.use-cases.js';
import { CatalogFacade } from './catalog.facade.js';
import { PackageRepository } from './infrastructure/package.repository.js';

@Module({
  imports: [AuditModule, SettingsModule],
  controllers: [PackagesController, AdminPackagesController],
  providers: [PackageRepository, PackagesUseCases, CatalogFacade],
  exports: [CatalogFacade],
})
export class CatalogModule {}
