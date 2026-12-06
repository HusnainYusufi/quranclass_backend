import { describe, expect, it } from 'vitest';
import {
  defaultPriority,
  isSafeguarding,
  requesterCanReply,
  resolvedAtFor,
  statusAfterRequesterReply,
  statusAfterStaffMessage,
} from './ticket-rules.js';

describe('ticket rules (PRD §22)', () => {
  it('makes child-safety reports urgent and restricted', () => {
    expect(defaultPriority('CHILD_SAFETY')).toBe('URGENT');
    expect(defaultPriority('PAYMENT')).toBe('NORMAL');
    expect(isSafeguarding('CHILD_SAFETY')).toBe(true);
    expect(isSafeguarding('TEACHER_COMPLAINT')).toBe(false);
  });

  it('reopens a resolved ticket when the requester writes', () => {
    expect(statusAfterRequesterReply('RESOLVED')).toBe('OPEN');
    expect(statusAfterRequesterReply('WAITING_ON_REQUESTER')).toBe('IN_PROGRESS');
    expect(statusAfterRequesterReply('IN_PROGRESS')).toBe('IN_PROGRESS');
  });

  it('never lets the requester write on a closed ticket', () => {
    expect(requesterCanReply('CLOSED')).toBe(false);
    expect(requesterCanReply('RESOLVED')).toBe(true);
  });

  it('waits on the requester after a staff reply, not after an internal note', () => {
    expect(statusAfterStaffMessage('OPEN', false)).toBe('WAITING_ON_REQUESTER');
    expect(statusAfterStaffMessage('OPEN', true)).toBe('IN_PROGRESS');
    expect(statusAfterStaffMessage('WAITING_ON_REQUESTER', true)).toBe('WAITING_ON_REQUESTER');
    expect(statusAfterStaffMessage('RESOLVED', false)).toBe('RESOLVED');
  });

  it('keeps resolvedAt in step with the status', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const earlier = new Date('2026-12-06T10:00:00Z');
    expect(resolvedAtFor('RESOLVED', null, now)).toBe(now);
    expect(resolvedAtFor('CLOSED', earlier, now)).toBe(earlier);
    expect(resolvedAtFor('OPEN', earlier, now)).toBeNull();
  });
});
