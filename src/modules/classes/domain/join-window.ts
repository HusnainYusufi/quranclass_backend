import type { SessionStatus } from '../../../generated/prisma/enums.js';
import { isLive } from './session-status.js';

export interface JoinWindow {
  readonly opensAt: Date;
  readonly closesAt: Date;
}

/** The room opens `earlyJoinMinutes` before the start and closes at the scheduled end (ARCHITECTURE §5.7). */
export function joinWindow(
  session: { startsAt: Date; endsAt: Date },
  earlyJoinMinutes: number,
): JoinWindow {
  return {
    opensAt: new Date(session.startsAt.getTime() - earlyJoinMinutes * 60_000),
    closesAt: session.endsAt,
  };
}

export type JoinBlock = 'not-confirmed' | 'finished' | 'too-early' | 'too-late' | null;

/** Why the room cannot be joined now, or null when it can. */
export function joinBlock(
  session: {
    status: SessionStatus;
    startsAt: Date;
    endsAt: Date;
    /** Set once the Ustad ended the class for everyone. */
    endRequestedAt?: Date | null;
  },
  earlyJoinMinutes: number,
  now: Date,
): JoinBlock {
  if (session.status === 'TENTATIVE') {
    return 'not-confirmed';
  }
  if (!isLive(session.status) || session.endRequestedAt) {
    return 'finished';
  }
  const window = joinWindow(session, earlyJoinMinutes);
  if (now < window.opensAt) {
    return 'too-early';
  }
  if (now >= window.closesAt) {
    return 'too-late';
  }
  return null;
}
