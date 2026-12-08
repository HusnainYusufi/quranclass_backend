import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { ContactUseCases } from '../application/contact.use-cases.js';
import {
  type ContactMessageBody,
  contactMessageSchema,
  type ContactReceipt,
  contactReceiptSchema,
} from '../contact.contracts.js';

/**
 * The public Contact page (PRD §4). No account needed; five messages an hour
 * per client, a honeypot field, and resends within ten minutes are folded
 * into the first message.
 */
@ApiTags('support')
@Public()
@Controller('contact')
export class ContactController {
  constructor(private readonly contact: ContactUseCases) {}

  @Post()
  @HttpCode(202)
  @Throttle({ default: { ttl: 3_600_000, limit: 5 } })
  @ApiZodResponse(202, contactReceiptSchema)
  submit(
    @Body({ schema: contactMessageSchema }) body: ContactMessageBody,
    @CurrentClient() client: ClientMeta,
  ): Promise<ContactReceipt> {
    return this.contact.submit(body, client);
  }
}
