import { Injectable, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { BookingLifecycle } from './lifecycle.service.js';

/** Events from finance and classes that move bookings forward. Names are stable: do not rename. */
@Injectable()
export class BookingEventHandlers implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly lifecycle: BookingLifecycle,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('invoice.paid', 'booking.invoice-paid', (payload, tx) =>
      this.lifecycle.onInvoicePaid(payload, tx),
    );
    this.bus.subscribe('session.completed', 'booking.session-completed', (payload, tx) =>
      this.lifecycle.onSessionCompleted(payload, tx),
    );
    this.bus.subscribe('session.missed', 'booking.session-missed', (payload, tx) =>
      this.lifecycle.onSessionMissed(payload, tx),
    );
    this.bus.subscribe('session.cancelled', 'booking.session-cancelled', async (payload, tx) => {
      await this.lifecycle.maybeComplete(tx, payload.bookingId);
    });
  }
}
