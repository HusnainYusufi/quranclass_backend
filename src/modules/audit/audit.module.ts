import { Module } from '@nestjs/common';
import { AuditFacade } from './audit.facade.js';
import { AuditChainService } from './application/audit-chain.service.js';

@Module({
  providers: [AuditFacade, AuditChainService],
  exports: [AuditFacade, AuditChainService],
})
export class AuditModule {}
