import type { ModuleRef } from '@nestjs/core';
import type { Actor } from '../../../common/auth/principal.js';

/**
 * Whether the requester takes part in the class or booking a ticket names
 * (ARCHITECTURE §8): the Ustad, the learner, a guardian of the learner, and
 * for bookings the payer. The classes and booking modules provide these under
 * the tokens below; support cannot import them (both import support), so
 * they are looked up at call time.
 */
export interface TicketLinkAccess {
  canLink(actor: Actor, id: string): Promise<boolean>;
}

export const TICKET_SESSION_ACCESS = Symbol('TicketSessionAccess');
export const TICKET_BOOKING_ACCESS = Symbol('TicketBookingAccess');

/** The check if its module is loaded (it is in the app; unit tests may omit it). */
export function findLinkAccess(moduleRef: ModuleRef, token: symbol): TicketLinkAccess | null {
  try {
    return moduleRef.get<TicketLinkAccess>(token, { strict: false });
  } catch {
    return null;
  }
}
