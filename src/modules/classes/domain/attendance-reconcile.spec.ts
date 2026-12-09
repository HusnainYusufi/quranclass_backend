import { describe, expect, it } from 'vitest';
import {
  type KnownEvent,
  type PresencePing,
  reconcile,
  type RoomConnection,
} from './attendance-reconcile.js';

const t0 = new Date('2026-12-07T13:00:00Z');
const s = (seconds: number) => new Date(t0.getTime() + seconds * 1000);
const USER = '01a24bf2-9919-7370-be56-73decfe7aa38';

const event = (sid: string | null, type: 'JOINED' | 'LEFT', second: number): KnownEvent => ({
  participantSid: sid,
  userId: USER,
  role: 'USTAD',
  type,
  occurredAt: s(second),
});
const inRoom = (sid: string, joinedSecond: number): RoomConnection => ({
  participantSid: sid,
  userId: USER,
  role: 'USTAD',
  joinedAt: s(joinedSecond),
});
const ping = (sid: string, first: number, last: number): PresencePing => ({
  participantSid: sid,
  userId: USER,
  role: 'USTAD',
  firstSeenAt: s(first),
  lastSeenAt: s(last),
});

describe('reconcile', () => {
  it('adds a lost join for someone the media server says is in the room', () => {
    expect(reconcile([], [inRoom('PA_1', 20)], [], s(200))).toEqual([
      expect.objectContaining({
        participantSid: 'PA_1',
        type: 'JOINED',
        occurredAt: s(20),
        source: 'room',
      }),
    ]);
  });

  it('adds nothing when the record already matches the room', () => {
    expect(reconcile([event('PA_1', 'JOINED', 20)], [inRoom('PA_1', 20)], [], s(200))).toEqual([]);
  });

  it('closes a connection that left the room, just after its last heartbeat', () => {
    const added = reconcile([event('PA_1', 'JOINED', 0)], [], [ping('PA_1', 5, 120)], s(400));
    expect(added).toEqual([
      expect.objectContaining({ type: 'LEFT', occurredAt: s(150), source: 'presence' }),
    ]);
  });

  it('rebuilds a whole connection from heartbeats when every webhook was lost', () => {
    const added = reconcile([], null, [ping('PA_1', 30, 600)], s(800));
    expect(added.map((item) => [item.type, item.occurredAt])).toEqual([
      ['JOINED', s(30)],
      ['LEFT', s(630)],
    ]);
  });

  it('ignores heartbeats for a connection LiveKit never saw', () => {
    expect(reconcile([], [], [ping('PA_9', 30, 600)], s(620))).toEqual([]);
  });

  it('keeps a connection open while its heartbeats are fresh and the room cannot be asked', () => {
    expect(reconcile([event('PA_1', 'JOINED', 0)], null, [ping('PA_1', 5, 590)], s(600))).toEqual(
      [],
    );
  });

  it('waits for a webhook leave before closing a connection with no heartbeats', () => {
    expect(reconcile([event('PA_1', 'JOINED', 570)], [], [], s(600))).toEqual([]);
    expect(reconcile([event('PA_1', 'JOINED', 0)], [], [], s(600))).toEqual([
      expect.objectContaining({ type: 'LEFT', occurredAt: s(600), source: 'room' }),
    ]);
  });

  it('never touches sessions with events recorded before SIDs were stored', () => {
    expect(reconcile([event(null, 'JOINED', 0)], [inRoom('PA_1', 20)], [], s(200))).toEqual([]);
  });
});
