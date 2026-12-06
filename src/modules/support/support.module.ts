import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { StorageModule } from '../storage/index.js';
import { AdminSupportTicketsController } from './api/admin-support-tickets.controller.js';
import { SupportTicketsController } from './api/support-tickets.controller.js';
import { RequesterTicketsUseCases } from './application/requester-tickets.use-cases.js';
import { StaffTicketsUseCases } from './application/staff-tickets.use-cases.js';
import { TicketsService } from './application/tickets.service.js';
import { TicketRepository } from './infrastructure/ticket.repository.js';
import { SupportFacade } from './support.facade.js';

@Module({
  imports: [IdentityModule, StorageModule, AuditModule],
  controllers: [SupportTicketsController, AdminSupportTicketsController],
  providers: [
    TicketRepository,
    TicketsService,
    RequesterTicketsUseCases,
    StaffTicketsUseCases,
    SupportFacade,
  ],
  exports: [SupportFacade],
})
export class SupportModule {}
