import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { DomainError } from '../../../common/errors/domain-error.js';
import type { TicketLinkAccess } from '../../support/index.js';
import { SessionAccess } from './session-access.js';

/** Classes' answer to whether a support ticket may name a class (see TICKET_SESSION_ACCESS). */
@Injectable()
export class TicketSessionAccess implements TicketLinkAccess {
  constructor(private readonly access: SessionAccess) {}

  async canLink(actor: Actor, sessionId: string): Promise<boolean> {
    try {
      await this.access.requireParticipant(actor, sessionId);
      return true;
    } catch (error) {
      if (error instanceof DomainError && error.kind === 'not_found') {
        return false;
      }
      throw error;
    }
  }
}
