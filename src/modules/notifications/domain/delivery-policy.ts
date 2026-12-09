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

export interface ChannelContext {
  /** Channels the user turned off. */
  readonly disabled: ReadonlySet<NotificationChannel>;
  /** Channels the user turned on explicitly (opt-in channels need this). */
  readonly enabled: ReadonlySet<NotificationChannel>;
  /** The user has at least one browser subscribed to push. */
  readonly hasPush: boolean;
  /** Channels the platform can send on right now. */
  readonly available: ReadonlySet<NotificationChannel>;
}

/** WhatsApp needs the user's explicit opt-in (WhatsApp Business policy). */
export const OPT_IN_CHANNELS: ReadonlySet<NotificationChannel> = new Set(['WHATSAPP']);

/**
 * Channels for one message to one user. Push mirrors email (anything worth
 * leaving the app for) and goes only to users with a subscribed browser;
 * WhatsApp mirrors SMS (time-critical messages) and needs an opt-in.
 */
export function planChannels(
  templateChannels: readonly NotificationChannel[],
  context: ChannelContext,
): NotificationChannel[] {
  const wanted = new Set(templateChannels);
  if (wanted.has('EMAIL') && context.hasPush) {
    wanted.add('PUSH');
  }
  if (wanted.has('SMS')) {
    wanted.add('WHATSAPP');
  }
  return [...wanted].filter((channel) => {
    if (LOCKED_CHANNELS.has(channel)) {
      return true;
    }
    if (!context.available.has(channel) || context.disabled.has(channel)) {
      return false;
    }
    return !OPT_IN_CHANNELS.has(channel) || context.enabled.has(channel);
  });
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
