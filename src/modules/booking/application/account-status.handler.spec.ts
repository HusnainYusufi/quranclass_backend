import { describe, expect, it, vi } from 'vitest';
import { BookingAccountStatusHandler } from './account-status.handler.js';

const payload = {
  userId: 'user-1',
  status: 'SUSPENDED' as const,
  previous: 'ACTIVE' as const,
  byStaff: true,
  actorId: 'staff-1',
};

function setup(bookings: unknown[]) {
  const openTicket = vi.fn().mockResolvedValue({ id: 't1', number: 'TKT-1' });
  const findMany = vi.fn().mockResolvedValue(bookings);
  const handler = new BookingAccountStatusHandler(
    { subscribe: vi.fn() } as never,
    { openTicket } as never,
  );
  return { handler, openTicket, tx: { booking: { findMany } } as never, findMany };
}

const booking = (id: string, payerId: string) => ({
  id,
  status: 'CONFIRMED',
  payerId,
  student: { userId: 'learner-1' },
  teacher: { userId: 'ustad-1', displayName: 'Ustad Ahmed' },
});

describe('BookingAccountStatusHandler', () => {
  it('opens one internal staff ticket listing the live bookings', async () => {
    const { handler, openTicket, tx } = setup([booking('b1', 'user-1'), booking('b2', 'user-1')]);
    await handler.onStatusChanged(payload, tx);
    expect(openTicket).toHaveBeenCalledTimes(1);
    const [, ticket] = openTicket.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(ticket).toMatchObject({
      requesterId: 'staff-1',
      category: 'BOOKING',
      internal: true,
      bookingId: null,
    });
    expect(ticket.body).toContain('Booking b1 (CONFIRMED)');
    expect(ticket.body).toContain('this account is the payer');
  });

  it('links the booking when there is only one', async () => {
    const { handler, openTicket, tx } = setup([booking('b1', 'user-1')]);
    await handler.onStatusChanged({ ...payload, status: 'DEACTIVATED' }, tx);
    expect(openTicket.mock.calls[0]?.[1]).toMatchObject({ bookingId: 'b1' });
  });

  it('does nothing on reactivation, repeat changes or no live bookings', async () => {
    const { handler, openTicket, tx, findMany } = setup([]);
    await handler.onStatusChanged({ ...payload, status: 'ACTIVE', previous: 'SUSPENDED' }, tx);
    await handler.onStatusChanged({ ...payload, status: 'DEACTIVATED', previous: 'SUSPENDED' }, tx);
    expect(findMany).not.toHaveBeenCalled();
    await handler.onStatusChanged(payload, tx);
    expect(openTicket).not.toHaveBeenCalled();
  });
});
