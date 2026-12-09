import type { AnnouncementAudience } from '../../../generated/prisma/client.js';

/** Who sees an announcement, from the roles a user holds. Everyone sees EVERYONE. */
export function audiencesFor(roles: ReadonlySet<string>): AnnouncementAudience[] {
  const audiences: AnnouncementAudience[] = ['EVERYONE'];
  if (roles.has('student')) audiences.push('LEARNERS');
  if (roles.has('parent')) audiences.push('PARENTS');
  if (roles.has('ustad')) audiences.push('USTADS');
  return audiences;
}

export interface ScheduleWindow {
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
}

/** Rejects a window that ends before it starts. Returns the error message or null. */
export function windowProblem(window: ScheduleWindow): string | null {
  if (window.startsAt && window.endsAt && window.endsAt <= window.startsAt) {
    return 'The end must come after the start.';
  }
  return null;
}

/** Whether a published announcement shows at `now`. */
export function isShowing(
  a: ScheduleWindow & { readonly status: string; readonly publishedAt: Date | null },
  now: Date,
): boolean {
  if (a.status !== 'PUBLISHED') return false;
  const from = a.startsAt ?? a.publishedAt;
  if (from && from > now) return false;
  return !(a.endsAt && a.endsAt <= now);
}
