import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import type { TicketLinkAccess } from '../../support/index.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { BookingParties } from './parties.js';

/** Booking's answer to whether a support ticket may name a booking (see TICKET_BOOKING_ACCESS). */
@Injectable()
export class TicketBookingAccess implements TicketLinkAccess {
  constructor(
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
  ) {}

  async canLink(actor: Actor, bookingId: string): Promise<boolean> {
    const booking = await this.repository.findBooking(bookingId);
    return booking !== null && (await this.parties.roleIn(actor, booking)) !== null;
  }
}
