import { describe, expect, it } from 'vitest';
import { canTransition, closureBlockers } from './closure.js';

describe('closureBlockers', () => {
  it('allows a customer with nothing open', () => {
    expect(closureBlockers({ isStaff: false, isUstad: false, openBookings: 0 })).toEqual([]);
  });

  it('lists every reason, with the open booking count', () => {
    expect(closureBlockers({ isStaff: true, isUstad: true, openBookings: 2 })).toEqual([
      { code: 'staff', count: null },
      { code: 'ustad', count: null },
      { code: 'open-bookings', count: 2 },
    ]);
  });
});

describe('canTransition', () => {
  it('suspends only an active account', () => {
    expect(canTransition('suspend', 'ACTIVE')).toBe(true);
    expect(canTransition('suspend', 'SUSPENDED')).toBe(false);
    expect(canTransition('suspend', 'DEACTIVATED')).toBe(false);
  });

  it('reactivates a suspended or deactivated account', () => {
    expect(canTransition('reactivate', 'SUSPENDED')).toBe(true);
    expect(canTransition('reactivate', 'DEACTIVATED')).toBe(true);
    expect(canTransition('reactivate', 'ACTIVE')).toBe(false);
  });

  it('deactivates an account that is not already deactivated', () => {
    expect(canTransition('deactivate', 'ACTIVE')).toBe(true);
    expect(canTransition('deactivate', 'SUSPENDED')).toBe(true);
    expect(canTransition('deactivate', 'DEACTIVATED')).toBe(false);
  });
});
