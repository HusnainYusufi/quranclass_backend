import { describe, expect, it } from 'vitest';
import { interviewJoinBlock, interviewRoomName, interviewWindow } from './interview-window.js';

const base = {
  status: 'SCHEDULED' as const,
  mode: 'IN_PLATFORM' as const,
  scheduledAt: new Date('2026-12-10T10:00:00Z'),
  durationMinutes: 45,
};
const at = (iso: string) => new Date(iso);

describe('interviewWindow', () => {
  it('opens 15 minutes early and closes 30 minutes after the planned end', () => {
    const window = interviewWindow(base);
    expect(window.opensAt.toISOString()).toBe('2026-12-10T09:45:00.000Z');
    expect(window.closesAt.toISOString()).toBe('2026-12-10T11:15:00.000Z');
  });
});

describe('interviewJoinBlock', () => {
  it('allows joining inside the window', () => {
    expect(interviewJoinBlock(base, at('2026-12-10T09:45:00Z'))).toBeNull();
    expect(interviewJoinBlock(base, at('2026-12-10T11:15:00Z'))).toBeNull();
  });

  it('blocks outside the window', () => {
    expect(interviewJoinBlock(base, at('2026-12-10T09:44:59Z'))).toBe('too-early');
    expect(interviewJoinBlock(base, at('2026-12-10T11:15:01Z'))).toBe('too-late');
  });

  it('blocks interviews that are not in-platform or not scheduled', () => {
    const now = at('2026-12-10T10:00:00Z');
    expect(interviewJoinBlock({ ...base, mode: 'EXTERNAL_LINK' }, now)).toBe('not-in-platform');
    expect(interviewJoinBlock({ ...base, status: 'CANCELLED' }, now)).toBe('not-scheduled');
  });

  it('names rooms so the class webhook ignores them', () => {
    expect(interviewRoomName('abc')).toBe('interview-abc');
    expect(interviewRoomName('abc').startsWith('session-')).toBe(false);
  });
});
