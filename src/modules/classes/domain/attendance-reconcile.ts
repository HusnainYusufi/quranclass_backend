import type { ParticipantRole } from '../../../generated/prisma/enums.js';

/**
 * Attendance reconciliation (ARCHITECTURE §5.7): webhooks are the main source
 * of joins and leaves, but a lost delivery must not turn a present party into
 * a no-show. Two more sources fill the gaps: who the media server says is in
 * the room now, and the classroom's own presence heartbeats. Each LiveKit
 * connection (participant SID) gets at most one join and one leave, whichever
 * source records it first. Plain functions: no clock, no database.
 */

export interface KnownEvent {
  readonly participantSid: string | null;
  readonly userId: string;
  readonly role: ParticipantRole;
  readonly type: 'JOINED' | 'LEFT';
  readonly occurredAt: Date;
}

export interface RoomConnection {
  readonly participantSid: string;
  readonly userId: string;
  readonly role: ParticipantRole;
  /** When the connection joined; null if the media server did not say. */
  readonly joinedAt: Date | null;
}

export interface PresencePing {
  readonly participantSid: string;
  readonly userId: string;
  readonly role: ParticipantRole;
  readonly firstSeenAt: Date;
  readonly lastSeenAt: Date;
}

export interface SyntheticEvent {
  readonly participantSid: string;
  readonly userId: string;
  readonly role: ParticipantRole;
  readonly type: 'JOINED' | 'LEFT';
  readonly occurredAt: Date;
  readonly source: 'room' | 'presence';
}

export interface ReconcileOptions {
  /** How often the classroom sends a heartbeat. */
  readonly pingIntervalMs: number;
  /** A connection with no heartbeat for this long is gone. */
  readonly staleAfterMs: number;
}

export const RECONCILE_DEFAULTS: ReconcileOptions = {
  pingIntervalMs: 30_000,
  staleAfterMs: 75_000,
};

/**
 * The joins and leaves to add so the record matches reality.
 *
 * - `room` is null when the media server could not be asked; then
 *   heartbeats alone may add a connection. Otherwise heartbeats only time the
 *   leave of a connection LiveKit has seen, so a client cannot invent presence.
 * - Events recorded before SIDs were stored (legacy rows) make the session
 *   unsafe to reconcile, so nothing is added for it.
 */
export function reconcile(
  events: readonly KnownEvent[],
  room: readonly RoomConnection[] | null,
  pings: readonly PresencePing[],
  now: Date,
  options: ReconcileOptions = RECONCILE_DEFAULTS,
): SyntheticEvent[] {
  if (events.some((event) => event.participantSid === null)) {
    return [];
  }
  const joins = new Map<string, KnownEvent>();
  const left = new Set<string>();
  for (const event of events) {
    const sid = event.participantSid as string;
    if (event.type === 'JOINED') {
      joins.set(sid, event);
    } else {
      left.add(sid);
    }
  }
  const inRoom = new Map((room ?? []).map((connection) => [connection.participantSid, connection]));
  const pingBySid = new Map(pings.map((ping) => [ping.participantSid, ping]));
  const sids = new Set<string>([...joins.keys(), ...inRoom.keys(), ...pingBySid.keys()]);
  const added: SyntheticEvent[] = [];

  for (const sid of sids) {
    const connection = inRoom.get(sid);
    const ping = pingBySid.get(sid);
    const known = joins.get(sid);
    const who = connection ?? ping ?? known;
    if (!who) {
      continue;
    }
    if (!known && !connection && room !== null) {
      // A heartbeat alone proves nothing while the media server can be asked:
      // only a connection LiveKit has seen counts.
      continue;
    }
    let joinedAt = known?.occurredAt ?? null;
    if (!known) {
      joinedAt = earliest(connection?.joinedAt ?? null, ping?.firstSeenAt ?? null) ?? now;
      added.push({
        participantSid: sid,
        userId: who.userId,
        role: who.role,
        type: 'JOINED',
        occurredAt: joinedAt,
        source: connection ? 'room' : 'presence',
      });
    }
    if (left.has(sid) || connection) {
      continue;
    }
    const leave = leaveTime(room !== null, ping, joinedAt ?? now, now, options);
    if (leave) {
      added.push({
        participantSid: sid,
        userId: who.userId,
        role: who.role,
        type: 'LEFT',
        occurredAt: leave,
        source: ping ? 'presence' : 'room',
      });
    }
  }
  return added;
}

/**
 * When a connection that is not in the room (or whose heartbeats stopped)
 * left: just after its last heartbeat when there is one. Without heartbeats,
 * now, once the media server confirms it is gone and its webhook had time to
 * arrive. Null while it cannot be told yet.
 */
function leaveTime(
  roomKnown: boolean,
  ping: PresencePing | undefined,
  joinedAt: Date,
  now: Date,
  options: ReconcileOptions,
): Date | null {
  if (ping) {
    const stale = now.getTime() - ping.lastSeenAt.getTime() >= options.staleAfterMs;
    if (!roomKnown && !stale) {
      return null;
    }
    const after = new Date(ping.lastSeenAt.getTime() + options.pingIntervalMs);
    return after < now ? after : now;
  }
  if (roomKnown && now.getTime() - joinedAt.getTime() >= options.staleAfterMs) {
    return now;
  }
  return null;
}

function earliest(a: Date | null, b: Date | null): Date | null {
  if (!a) {
    return b;
  }
  if (!b) {
    return a;
  }
  return a <= b ? a : b;
}
