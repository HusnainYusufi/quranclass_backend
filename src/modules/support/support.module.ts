import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { StorageModule } from '../storage/index.js';
import { AdminContactMessagesController } from './api/admin-contact-messages.controller.js';
import { AdminSupportTicketsController } from './api/admin-support-tickets.controller.js';
import { ContactController } from './api/contact.controller.js';
import { SupportTicketsController } from './api/support-tickets.controller.js';
import { ContactUseCases } from './application/contact.use-cases.js';
import { RequesterTicketsUseCases } from './application/requester-tickets.use-cases.js';
import { StaffTicketsUseCases } from './application/staff-tickets.use-cases.js';
import { TicketsService } from './application/tickets.service.js';
import { TicketRepository } from './infrastructure/ticket.repository.js';
import { SupportFacade } from './support.facade.js';

@Module({
  imports: [IdentityModule, StorageModule, AuditModule],
  controllers: [
    SupportTicketsController,
    AdminSupportTicketsController,
    ContactController,
    AdminContactMessagesController,
  ],
  providers: [
    TicketRepository,
    TicketsService,
    RequesterTicketsUseCases,
    StaffTicketsUseCases,
    ContactUseCases,
    SupportFacade,
  ],
  exports: [SupportFacade],
})
export class SupportModule {}
