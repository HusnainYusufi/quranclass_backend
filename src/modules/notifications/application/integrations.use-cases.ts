import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidInputError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import type { NotificationChannel } from '../../../generated/prisma/client.js';
import { MailSender } from '../../../infrastructure/mail/mail-sender.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade, SMS_SENDER, type SmsSender } from '../../identity/index.js';
import { ping as pingClamd } from '../../storage/infrastructure/clamd-client.js';
import { StorageFacade } from '../../storage/index.js';
import { buildEmail, buildSms } from '../domain/render.js';
import { PushSender } from '../infrastructure/push-sender.js';
import { WhatsAppSender } from '../infrastructure/whatsapp-sender.js';
import type {
  IntegrationListView,
  IntegrationTestBody,
  IntegrationTestResultView,
  IntegrationView,
} from '../notifications-admin.contracts.js';

const CHECK_TIMEOUT_MS = 5_000;

type Check = Pick<IntegrationView, 'state' | 'mode' | 'detail'>;

async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    return response.status < 500;
  } catch {
    return false;
  }
}

/** "ayesha@example.com" → "a***@example.com"; "+923001234567" → "•••4567". */
export function maskTarget(value: string): string {
  const at = value.indexOf('@');
  if (at > 0) {
    return `${value[0]}***${value.slice(at)}`;
  }
  return `•••${value.slice(-4)}`;
}

/** Provider status for the admin Integrations page, and test sends to the staff member (PRD §18). */
@Injectable()
export class IntegrationsUseCases {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly mail: MailSender,
    private readonly push: PushSender,
    private readonly whatsapp: WhatsAppSender,
    private readonly storage: StorageFacade,
    private readonly identity: IdentityFacade,
    private readonly audit: AuditFacade,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  async list(): Promise<IntegrationListView> {
    const env = <K extends keyof Env>(key: K) => this.config.get(key, { infer: true });
    const [stats, errors] = await Promise.all([this.deliveryStats(), this.lastErrors()]);
    const channel = (name: NotificationChannel) => ({
      last24h: stats.get(name) ?? { sent: 0, failed: 0, skipped: 0, queued: 0 },
      lastError: errors.get(name) ?? null,
    });
    const none: Pick<IntegrationView, 'last24h' | 'lastError'> = { last24h: null, lastError: null };

    const checks: [IntegrationView['key'], Promise<Check>, typeof none, boolean][] = [
      ['email', this.checkEmail(), channel('EMAIL'), true],
      [
        'sms',
        Promise.resolve<Check>(
          env('SMS_PROVIDER') === 'twilio'
            ? { state: 'unknown', mode: 'twilio', detail: null }
            : { state: 'off', mode: 'log', detail: 'Codes are only written to the log.' },
        ),
        channel('SMS'),
        true,
      ],
      [
        'push',
        this.prisma.pushSubscription.count().then<Check>((count) =>
          this.push.configured
            ? { state: 'ok', mode: 'web-push', detail: `${count} subscribed browsers` }
            : {
                state: 'off',
                mode: 'off',
                detail: 'Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.',
              },
        ),
        channel('PUSH'),
        true,
      ],
      [
        'whatsapp',
        Promise.resolve<Check>(
          this.whatsapp.configured
            ? { state: 'unknown', mode: 'twilio', detail: null }
            : {
                state: 'off',
                mode: 'off',
                detail: 'Set WHATSAPP_PROVIDER=twilio and its templates.',
              },
        ),
        channel('WHATSAPP'),
        true,
      ],
      ['clamav', this.checkClamav(), none, false],
      [
        'livekit',
        reachable(env('LIVEKIT_URL')).then<Check>((ok) => ({
          state: ok ? 'ok' : 'down',
          mode: 'livekit',
          detail: env('LIVEKIT_PUBLIC_URL'),
        })),
        none,
        false,
      ],
      [
        'storage',
        this.storage.pingStorage().then<Check>((ok) => ({
          state: ok ? 'ok' : 'down',
          mode: 's3',
          detail: env('S3_BUCKET'),
        })),
        none,
        false,
      ],
      [
        'keycloak',
        reachable(
          `${env('KEYCLOAK_URL').replace(/\/+$/, '')}/realms/${env('KEYCLOAK_REALM')}/.well-known/openid-configuration`,
        ).then<Check>((ok) => ({
          state: ok ? 'ok' : 'down',
          mode: 'keycloak',
          detail: env('KEYCLOAK_REALM'),
        })),
        none,
        false,
      ],
      ['redis', this.checkRedis(env('REDIS_URL')), none, false],
      [
        'sentry',
        Promise.resolve<Check>(
          env('SENTRY_DSN')
            ? { state: 'ok', mode: 'sentry', detail: env('SENTRY_ENVIRONMENT') ?? null }
            : { state: 'off', mode: 'off', detail: 'Set SENTRY_DSN to report errors.' },
        ),
        none,
        false,
      ],
    ];
    const items = await Promise.all(
      checks.map(async ([key, check, extra, testable]) => ({
        key,
        ...(await check),
        ...extra,
        testable,
      })),
    );
    return { items, checkedAt: new Date().toISOString() };
  }

  /** Sends a test message to the staff member who asks, never to anyone else. */
  async test(actor: Actor, body: IntegrationTestBody): Promise<IntegrationTestResultView> {
    const contact = (await this.identity.findContacts([actor.userId])).get(actor.userId);
    const locale = contact?.preferredLanguage ?? 'en';
    const rendered =
      locale === 'ur'
        ? {
            title: 'آزمائشی پیغام',
            body: 'یہ قرآن کلاس کا آزمائشی پیغام ہے۔ کچھ کرنے کی ضرورت نہیں۔',
          }
        : {
            title: 'Test message',
            body: 'This is a test message from Quran Class. No action is needed.',
          };
    const portal = `${this.config.get('PORTAL_URL', { infer: true }).replace(/\/+$/, '')}/${locale}`;
    let result: IntegrationTestResultView;
    try {
      result =
        body.channel === 'push'
          ? await this.testPush(actor)
          : await this.sendTest(body.channel, contact, rendered, portal, locale);
    } catch (error) {
      result = {
        ok: false,
        target: null,
        detail: error instanceof Error ? error.message.slice(0, 300) : 'Failed',
      };
    }
    await this.audit.record({
      actorId: actor.userId,
      action: 'integration.tested',
      entityType: 'integration',
      entityId: actor.userId,
      metadata: { channel: body.channel, ok: result.ok },
    });
    return result;
  }

  private async sendTest(
    channel: Exclude<IntegrationTestBody['channel'], 'push'>,
    contact: { email: string | null; phone: string | null } | undefined,
    rendered: { title: string; body: string },
    url: string,
    locale: 'en' | 'ur',
  ): Promise<IntegrationTestResultView> {
    switch (channel) {
      case 'email': {
        if (!contact?.email) throw noTarget('Your account has no email address.');
        await this.mail.send({ to: contact.email, ...buildEmail(rendered, url, locale) });
        return { ok: true, target: maskTarget(contact.email), detail: null };
      }
      case 'sms': {
        if (!contact?.phone) throw noTarget('Your account has no verified mobile number.');
        const receipt = await this.sms.send(contact.phone, buildSms(rendered, locale));
        return { ok: true, target: maskTarget(contact.phone), detail: receipt.providerRef ?? null };
      }
      case 'whatsapp': {
        if (!contact?.phone) throw noTarget('Your account has no verified mobile number.');
        const receipt = await this.whatsapp.send(contact.phone, { ...rendered, url }, locale);
        return { ok: true, target: maskTarget(contact.phone), detail: receipt.providerRef };
      }
    }
  }

  /** Push tests go to every browser of the staff member. */
  private async testPush(actor: Actor): Promise<IntegrationTestResultView> {
    const targets = await this.prisma.pushSubscription.findMany({
      where: { userId: actor.userId },
    });
    if (targets.length === 0) {
      return {
        ok: false,
        target: null,
        detail: 'Turn on browser notifications in your settings first.',
      };
    }
    let sent = 0;
    for (const target of targets) {
      if (
        (await this.push.send(target, {
          title: 'Quran Class',
          body: 'Test notification',
          url: '/',
        })) === 'sent'
      ) {
        sent += 1;
      }
    }
    return { ok: sent > 0, target: `${sent}/${targets.length} browsers`, detail: null };
  }

  private async checkEmail(): Promise<Check> {
    const result = await this.mail.verify();
    if (result === 'log') {
      return { state: 'off', mode: 'log', detail: 'Emails are only written to the log.' };
    }
    return { state: result ? 'ok' : 'down', mode: 'smtp', detail: null };
  }

  private async checkClamav(): Promise<Check> {
    if (this.config.get('FILE_SCAN_MODE', { infer: true }) === 'skip') {
      return { state: 'off', mode: 'skip', detail: 'Uploads are not scanned.' };
    }
    const ok = await pingClamd({
      host: this.config.get('CLAMAV_HOST', { infer: true }),
      port: this.config.get('CLAMAV_PORT', { infer: true }),
      timeoutMs: CHECK_TIMEOUT_MS,
    });
    return { state: ok ? 'ok' : 'down', mode: 'clamav', detail: null };
  }

  private async checkRedis(url: string | undefined): Promise<Check> {
    if (!url) {
      return { state: 'off', mode: 'memory', detail: 'Rate limits are counted per API process.' };
    }
    const client = new Redis(url, {
      lazyConnect: true,
      connectTimeout: CHECK_TIMEOUT_MS,
      maxRetriesPerRequest: 0,
    });
    try {
      await client.connect();
      return {
        state: (await client.ping()) === 'PONG' ? 'ok' : 'down',
        mode: 'redis',
        detail: null,
      };
    } catch {
      return { state: 'down', mode: 'redis', detail: null };
    } finally {
      client.disconnect();
    }
  }

  private async deliveryStats() {
    const rows = await this.prisma.deliveryLog.groupBy({
      by: ['channel', 'status'],
      where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } },
      _count: { _all: true },
    });
    const stats = new Map<
      NotificationChannel,
      { sent: number; failed: number; skipped: number; queued: number }
    >();
    for (const row of rows) {
      const entry = stats.get(row.channel) ?? { sent: 0, failed: 0, skipped: 0, queued: 0 };
      const key = row.status.toLowerCase() as keyof typeof entry;
      entry[key] += row._count._all;
      stats.set(row.channel, entry);
    }
    return stats;
  }

  private async lastErrors() {
    const rows = await this.prisma.$queryRaw<
      { channel: NotificationChannel; updated_at: Date; last_error: string }[]
    >`
      SELECT DISTINCT ON (channel) channel, updated_at, last_error
      FROM delivery_logs
      WHERE last_error IS NOT NULL AND status IN ('FAILED', 'QUEUED')
        AND updated_at > now() - interval '7 days'
      ORDER BY channel, updated_at DESC`;
    return new Map(
      rows.map((row) => [
        row.channel,
        { at: row.updated_at.toISOString(), message: row.last_error.slice(0, 300) },
      ]),
    );
  }
}

function noTarget(message: string): InvalidInputError {
  return new InvalidInputError('integration-test-no-target', message);
}
