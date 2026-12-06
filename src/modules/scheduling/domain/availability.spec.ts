import { describe, expect, it } from 'vitest';
import {
  expandWindows,
  hasOverlappingWindows,
  holidayInterval,
  isCovered,
  mergeIntervals,
  startSlots,
  subtractIntervals,
} from './availability.js';

const at = (iso: string) => new Date(iso);
const range = (start: string, end: string) => ({ start: at(start), end: at(end) });
const iso = (intervals: { start: Date; end: Date }[]) =>
  intervals.map((i) => [i.start.toISOString(), i.end.toISOString()]);

describe('availability', () => {
  it('expands weekly windows in the Ustad zone to UTC', () => {
    // Monday 2026-12-07, 17:00–19:00 Karachi = 12:00–14:00 UTC.
    const windows = [{ weekday: 1, startMinute: 1020, endMinute: 1140, timezone: 'Asia/Karachi' }];
    const result = expandWindows(windows, at('2026-12-06T00:00:00Z'), at('2026-12-15T00:00:00Z'));
    expect(iso(result)).toEqual([
      ['2026-12-07T12:00:00.000Z', '2026-12-07T14:00:00.000Z'],
      ['2026-12-14T12:00:00.000Z', '2026-12-14T14:00:00.000Z'],
    ]);
  });

  it('clips windows to the requested range', () => {
    const windows = [{ weekday: 1, startMinute: 1020, endMinute: 1140, timezone: 'Asia/Karachi' }];
    const result = expandWindows(windows, at('2026-12-07T13:00:00Z'), at('2026-12-08T00:00:00Z'));
    expect(iso(result)).toEqual([['2026-12-07T13:00:00.000Z', '2026-12-07T14:00:00.000Z']]);
  });

  it('merges and subtracts intervals', () => {
    const merged = mergeIntervals([
      range('2026-12-07T10:00:00Z', '2026-12-07T11:00:00Z'),
      range('2026-12-07T11:00:00Z', '2026-12-07T12:00:00Z'),
    ]);
    expect(iso(merged)).toEqual([['2026-12-07T10:00:00.000Z', '2026-12-07T12:00:00.000Z']]);
    const free = subtractIntervals(merged, [range('2026-12-07T10:30:00Z', '2026-12-07T11:00:00Z')]);
    expect(iso(free)).toEqual([
      ['2026-12-07T10:00:00.000Z', '2026-12-07T10:30:00.000Z'],
      ['2026-12-07T11:00:00.000Z', '2026-12-07T12:00:00.000Z'],
    ]);
  });

  it('checks coverage', () => {
    const windows = [range('2026-12-07T10:00:00Z', '2026-12-07T12:00:00Z')];
    expect(isCovered(range('2026-12-07T11:00:00Z', '2026-12-07T12:00:00Z'), windows)).toBe(true);
    expect(isCovered(range('2026-12-07T11:30:00Z', '2026-12-07T12:30:00Z'), windows)).toBe(false);
  });

  it('builds start slots on the local grid after the lead time', () => {
    const free = [range('2026-12-07T12:10:00Z', '2026-12-07T14:00:00Z')];
    const slots = startSlots(free, 60, 30, at('2026-12-07T00:00:00Z'), 'Asia/Karachi');
    expect(slots.map((slot) => slot.toISOString())).toEqual([
      '2026-12-07T12:30:00.000Z',
      '2026-12-07T13:00:00.000Z',
    ]);
    const late = startSlots(free, 30, 30, at('2026-12-07T13:05:00Z'), 'Asia/Karachi');
    expect(late.map((slot) => slot.toISOString())).toEqual(['2026-12-07T13:30:00.000Z']);
  });

  it('aligns to the local grid in half-hour zones', () => {
    // India is +05:30: 18:00 local is 12:30 UTC.
    const free = [range('2026-12-07T12:20:00Z', '2026-12-07T13:30:00Z')];
    const slots = startSlots(free, 30, 30, at('2026-12-07T00:00:00Z'), 'Asia/Kolkata');
    expect(slots.map((slot) => slot.toISOString())).toEqual([
      '2026-12-07T12:30:00.000Z',
      '2026-12-07T13:00:00.000Z',
    ]);
  });

  it('turns holidays into whole local days', () => {
    expect(iso([holidayInterval('2027-03-10', '2027-03-11', 'Asia/Karachi')])).toEqual([
      ['2027-03-09T19:00:00.000Z', '2027-03-11T19:00:00.000Z'],
    ]);
  });

  it('detects overlapping windows on the same day', () => {
    expect(
      hasOverlappingWindows([
        { weekday: 1, startMinute: 600, endMinute: 700 },
        { weekday: 1, startMinute: 650, endMinute: 800 },
      ]),
    ).toBe(true);
    expect(
      hasOverlappingWindows([
        { weekday: 1, startMinute: 600, endMinute: 700 },
        { weekday: 2, startMinute: 650, endMinute: 800 },
        { weekday: 1, startMinute: 700, endMinute: 800 },
      ]),
    ).toBe(false);
  });
});
