import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { EventPayload } from '../../../common/events/event-types.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { SupportFacade } from '../../support/index.js';

/** Bookings that still have classes or payments ahead. */
const LIVE_BOOKING_STATUSES = ['AWAITING_PAYMENT', 'CONFIRMED', 'PAST_DUE'] as const;

/**
 * A suspended or deactivated payer, learner or Ustad can no longer sign in
 * (the auth guard refuses non-active accounts), so their live bookings need a
 * person to decide what happens next. One internal staff ticket lists them
 * (PRD §20: nothing ends silently). Bookings are not changed here.
 */
@Injectable()
export class BookingAccountStatusHandler implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly support: SupportFacade,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('account.status_changed', 'booking.account-status-changed', (payload, tx) =>
      this.onStatusChanged(payload, tx),
    );
  }

  async onStatusChanged(payload: EventPayload<'account.status_changed'>, tx: Tx): Promise<void> {
    if (payload.status === 'ACTIVE' || payload.previous !== 'ACTIVE') {
      return;
    }
    const bookings = await tx.booking.findMany({
      where: {
        status: { in: [...LIVE_BOOKING_STATUSES] },
        OR: [
          { payerId: payload.userId },
          { student: { userId: payload.userId } },
          { teacher: { userId: payload.userId } },
        ],
      },
      select: {
        id: true,
        status: true,
        payerId: true,
        student: { select: { userId: true } },
        teacher: { select: { userId: true, displayName: true } },
      },
      orderBy: { id: 'asc' },
    });
    if (bookings.length === 0) {
      return;
    }
    const action = payload.status === 'DEACTIVATED' ? 'deactivated' : 'suspended';
    const lines = bookings.map((booking) => {
      const roles = [
        booking.payerId === payload.userId ? 'payer' : null,
        booking.student.userId === payload.userId ? 'learner' : null,
        booking.teacher.userId === payload.userId ? 'Ustad' : null,
      ].filter(Boolean);
      return `- Booking ${booking.id} (${booking.status}) with Ustad ${booking.teacher.displayName}; this account is the ${roles.join(' and ')}`;
    });
    await this.support.openTicket(tx, {
      requesterId: payload.actorId,
      category: 'BOOKING',
      priority: 'HIGH',
      subject: `Account ${action}: ${bookings.length} live booking(s) need a decision`,
      body: [
        `User ${payload.userId} was ${action} and can no longer sign in.`,
        'Decide for each booking below whether to pause it, cancel it with a credit or refund, or wait for the account to be reactivated. Tell the other party.',
        '',
        ...lines,
      ].join('\n'),
      bookingId: bookings.length === 1 ? bookings[0]?.id : null,
      internal: true,
    });
  }
}
