import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../../common/auth/principal.js';
import type { Env } from '../../../config/env.js';
import type { StudentsFacade } from '../../students/index.js';
import type { TeachersFacade } from '../../teachers/index.js';
import type { BookingRepository } from '../infrastructure/booking.repository.js';
import { BookingParties } from './parties.js';
import { TicketBookingAccess } from './ticket-booking-access.js';

/** A support ticket may name a booking only for its parties; a guardian counts for their child. */

const booking = { id: 'b1', payerId: 'u-payer', studentId: 's-child', teacherId: 't1' };

function access() {
  const repository = {
    findBooking: vi.fn(async (id: string) => (id === 'b1' ? booking : null)),
  };
  const teachers = {
    findByUserId: vi.fn(async (userId: string) => (userId === 'u-ustad' ? { id: 't1' } : null)),
  };
  // canActFor covers the learner and their guardians (StudentsFacade).
  const students = {
    canActFor: vi.fn(
      async (userId: string, studentId: string) =>
        studentId === 's-child' && (userId === 'u-child' || userId === 'u-parent'),
    ),
  };
  const config = { get: vi.fn(() => true) };
  const parties = new BookingParties(
    teachers as unknown as TeachersFacade,
    students as unknown as StudentsFacade,
    config as unknown as ConfigService<Env, true>,
  );
  return new TicketBookingAccess(repository as unknown as BookingRepository, parties);
}

const user = (userId: string) =>
  ({ userId, mfa: false, permissions: new Set() }) as unknown as Actor;

describe('TicketBookingAccess', () => {
  it.each(['u-payer', 'u-child', 'u-parent', 'u-ustad'])('lets %s link the booking', async (id) => {
    await expect(access().canLink(user(id), 'b1')).resolves.toBe(true);
  });

  it('refuses a stranger and an unknown booking', async () => {
    await expect(access().canLink(user('u-stranger'), 'b1')).resolves.toBe(false);
    await expect(access().canLink(user('u-payer'), 'b-unknown')).resolves.toBe(false);
  });
});
