import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { ContactUseCases } from '../application/contact.use-cases.js';
import {
  contactMessagePageSchema,
  type ContactMessagesQuery,
  contactMessagesQuerySchema,
  type ContactMessageView,
  contactMessageViewSchema,
  type UpdateContactMessageBody,
  updateContactMessageSchema,
} from '../contact.contracts.js';

const id = z.uuid();

/** Messages from the public Contact page. Safeguarding ones also need support.safeguarding. */
@ApiTags('admin: support')
@ApiBearerAuth()
@RequirePermissions(Permission.SupportHandle)
@Controller('admin/support/contact-messages')
export class AdminContactMessagesController {
  constructor(private readonly contact: ContactUseCases) {}

  @Get()
  @ApiZodResponse(200, contactMessagePageSchema)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: contactMessagesQuerySchema }) query: ContactMessagesQuery,
  ): Promise<Page<ContactMessageView>> {
    return this.contact.list(actor, query);
  }

  @Get(':id')
  @ApiZodResponse(200, contactMessageViewSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) messageId: string,
  ): Promise<ContactMessageView> {
    return this.contact.get(actor, messageId);
  }

  /** Mark handled or spam (or back to new), with an internal note. */
  @Patch(':id')
  @ApiZodResponse(200, contactMessageViewSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) messageId: string,
    @Body({ schema: updateContactMessageSchema }) body: UpdateContactMessageBody,
  ): Promise<ContactMessageView> {
    return this.contact.update(actor, messageId, body);
  }
}
