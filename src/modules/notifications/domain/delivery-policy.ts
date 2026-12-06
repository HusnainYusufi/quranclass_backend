import type { NotificationChannel } from '../../../generated/prisma/enums.js';

/** Attempts before a delivery is marked FAILED. */
export const MAX_DELIVERY_ATTEMPTS = 5;

/** Wait before retry number `attempts` + 1: 30 s, 1 min, 2 min, 4 min, capped at 1 h. */
export function retryDelaySeconds(attempts: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempts - 1), 3_600);
}

/** IN_APP cannot be turned off; it is the record of every notification. */
export const LOCKED_CHANNELS: ReadonlySet<NotificationChannel> = new Set(['IN_APP']);

/** The template's channels minus those the user turned off. */
export function channelsFor(
  templateChannels: readonly NotificationChannel[],
  disabled: ReadonlySet<NotificationChannel>,
): NotificationChannel[] {
  return templateChannels.filter(
    (channel) => LOCKED_CHANNELS.has(channel) || !disabled.has(channel),
  );
}

/** Stable deduplication key for one message to one user on one channel. */
export function dedupeKey(base: string, userId: string, channel: NotificationChannel): string {
  return `${base}:${userId}:${channel}`;
}

/** Portal link with the recipient's language prefix, for email and SMS. */
export function portalUrl(portalBase: string, locale: string, link: string | null): string {
  const base = portalBase.replace(/\/+$/, '');
  if (!link) {
    return `${base}/${locale}`;
  }
  return `${base}/${locale}${link.startsWith('/') ? link : `/${link}`}`;
}
