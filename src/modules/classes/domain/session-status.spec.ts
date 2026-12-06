import { describe, expect, it } from 'vitest';
import { joinBlock } from './join-window.js';
import { liveStatus } from './session-status.js';

describe('liveStatus', () => {
  it('follows who is connected before the class starts', () => {
    expect(liveStatus(new Set(), false)).toBe('SCHEDULED');
    expect(liveStatus(new Set(['USTAD']), false)).toBe('WAITING_FOR_STUDENT');
    expect(liveStatus(new Set(['STUDENT']), false)).toBe('WAITING_FOR_USTAD');
    expect(liveStatus(new Set(['USTAD', 'STUDENT']), false)).toBe('IN_PROGRESS');
  });

  it('stays in progress after a drop once the class has started', () => {
    expect(liveStatus(new Set(['USTAD']), true)).toBe('IN_PROGRESS');
  });
});

describe('joinBlock', () => {
  const session = {
    status: 'SCHEDULED' as const,
    startsAt: new Date('2026-12-07T13:00:00Z'),
    endsAt: new Date('2026-12-07T13:30:00Z'),
  };

  it('opens the room early and closes it at the scheduled end', () => {
    expect(joinBlock(session, 10, new Date('2026-12-07T12:49:59Z'))).toBe('too-early');
    expect(joinBlock(session, 10, new Date('2026-12-07T12:50:00Z'))).toBeNull();
    expect(joinBlock(session, 10, new Date('2026-12-07T13:29:59Z'))).toBeNull();
    expect(joinBlock(session, 10, new Date('2026-12-07T13:30:00Z'))).toBe('too-late');
  });

  it('refuses unpaid and finished sessions', () => {
    const now = new Date('2026-12-07T13:05:00Z');
    expect(joinBlock({ ...session, status: 'TENTATIVE' }, 10, now)).toBe('not-confirmed');
    expect(joinBlock({ ...session, status: 'STUDENT_NO_SHOW' }, 10, now)).toBe('finished');
    expect(joinBlock({ ...session, status: 'IN_PROGRESS' }, 10, now)).toBeNull();
  });
});
