import { Module } from '@nestjs/common';
import { UploadsController } from './api/uploads.controller.js';
import { FileScanJob } from './application/file-scan.job.js';
import { ObjectStorage } from './infrastructure/object-storage.js';
import { StorageFacade } from './storage.facade.js';

@Module({
  controllers: [UploadsController],
  providers: [ObjectStorage, StorageFacade, FileScanJob],
  exports: [StorageFacade],
})
export class StorageModule {}
