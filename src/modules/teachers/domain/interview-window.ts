import type { InterviewMode, InterviewStatus } from '../../../generated/prisma/enums.js';

/** The interview room opens this long before the start. */
export const INTERVIEW_EARLY_JOIN_MINUTES = 15;
/** It stays open this long after the planned end, for overruns. */
export const INTERVIEW_GRACE_MINUTES = 30;

export interface InterviewTiming {
  readonly status: InterviewStatus;
  readonly mode: InterviewMode;
  readonly scheduledAt: Date;
  readonly durationMinutes: number;
}

export interface InterviewWindow {
  readonly opensAt: Date;
  readonly closesAt: Date;
}

export type InterviewJoinBlock = 'not-in-platform' | 'not-scheduled' | 'too-early' | 'too-late';

export function interviewWindow(interview: InterviewTiming): InterviewWindow {
  const start = interview.scheduledAt.getTime();
  return {
    opensAt: new Date(start - INTERVIEW_EARLY_JOIN_MINUTES * 60_000),
    closesAt: new Date(start + (interview.durationMinutes + INTERVIEW_GRACE_MINUTES) * 60_000),
  };
}

/** Why the interview room cannot be joined now, or null when it can (PRD §6). */
export function interviewJoinBlock(
  interview: InterviewTiming,
  now: Date,
): InterviewJoinBlock | null {
  if (interview.mode !== 'IN_PLATFORM') {
    return 'not-in-platform';
  }
  if (interview.status !== 'SCHEDULED') {
    return 'not-scheduled';
  }
  const window = interviewWindow(interview);
  if (now < window.opensAt) {
    return 'too-early';
  }
  if (now > window.closesAt) {
    return 'too-late';
  }
  return null;
}

/** LiveKit room of an interview; never matches the class room pattern. */
export const interviewRoomName = (interviewId: string): string => `interview-${interviewId}`;
