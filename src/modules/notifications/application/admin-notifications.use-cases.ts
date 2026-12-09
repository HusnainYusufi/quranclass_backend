import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Env } from '../../../config/env.js';
import type { DeliveryLog, PreferredLanguage, Prisma } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { toCsv } from '../../../common/csv/csv.js';
import { buildEmail, buildSms, renderTemplate } from '../domain/render.js';
import {
  allowedPlaceholders,
  applyOverrides,
  sampleData,
  unknownPlaceholders,
} from '../domain/template-overrides.js';
import { TEMPLATES, type TemplateKey } from '../domain/templates.js';
import type {
  BulkResultView,
  DeliveryDetailView,
  DeliveryQuery,
  DeliveryView,
  PreviewTemplateBody,
  SaveTemplateBody,
  TemplateDetailView,
  TemplatePreviewView,
  TemplateSummaryView,
} from '../notifications-admin.contracts.js';
import type { DeliveryPayload } from './notification-writer.js';
import { TemplateOverridesService } from './template-overrides.service.js';

const CSV_LIMIT = 5_000;
/** Only these can be sent again: the original attempt never reached the person. */
const RESENDABLE: ReadonlySet<string> = new Set(['FAILED', 'SKIPPED']);

function templateOf(key: string) {
  if (!Object.hasOwn(TEMPLATES, key)) {
    throw new NotFoundError(
      'template-not-found',
      'There is no notification template with this key.',
    );
  }
  return { key: key as TemplateKey, template: TEMPLATES[key as TemplateKey] };
}

/** Staff tools for notifications: template text and the delivery log (PRD §18, §19). */
@Injectable()
export class AdminNotificationsUseCases {
  private readonly portalBase: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
    private readonly audit: AuditFacade,
    private readonly overrides: TemplateOverridesService,
    config: ConfigService<Env, true>,
  ) {
    this.portalBase = config.get('PORTAL_URL', { infer: true });
  }

  // ── Templates ────────────────────────────────────────────────────────────

  async listTemplates(): Promise<TemplateSummaryView[]> {
    const [current, latest] = await Promise.all([
      this.overrides.all(),
      this.prisma.notificationTemplateOverride.groupBy({
        by: ['templateKey'],
        _max: { createdAt: true },
      }),
    ]);
    const updated = new Map(latest.map((row) => [row.templateKey, row._max.createdAt]));
    return Object.entries(TEMPLATES)
      .map(([key, template]) => {
        const override = current.get(key);
        return {
          key,
          channels: [...template.channels],
          overridden: (['en', 'ur'] as const).filter((locale) => override?.[locale]),
          updatedAt: updated.get(key)?.toISOString() ?? null,
        };
      })
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  async getTemplate(key: string): Promise<TemplateDetailView> {
    const { template } = templateOf(key);
    const [override, history] = await Promise.all([
      this.overrides.forTemplate(key),
      this.prisma.notificationTemplateOverride.findMany({
        where: { templateKey: key },
        orderBy: [{ createdAt: 'desc' }],
        take: 50,
      }),
    ]);
    const names = await this.identity.findContacts([...new Set(history.map((h) => h.createdById))]);
    return {
      key,
      channels: [...template.channels],
      placeholders: [...allowedPlaceholders(template)].sort(),
      builtIn: { en: { ...template.en }, ur: { ...template.ur } },
      current: { en: override?.en ?? null, ur: override?.ur ?? null },
      history: history.map((row) => ({
        id: row.id,
        locale: row.locale,
        version: row.version,
        title: row.title,
        body: row.body,
        reset: row.reset,
        createdBy: { id: row.createdById, name: names.get(row.createdById)?.fullName ?? '—' },
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async saveTemplate(
    actor: Actor,
    key: string,
    locale: PreferredLanguage,
    body: SaveTemplateBody,
  ): Promise<TemplateDetailView> {
    const { template } = templateOf(key);
    const unknown = unknownPlaceholders(body, template);
    if (unknown.length > 0) {
      throw new InvalidInputError(
        'template-placeholder-unknown',
        'The text uses placeholders this notification does not have.',
        { placeholders: unknown },
      );
    }
    await this.addVersion(actor, key, locale, { title: body.title, body: body.body, reset: false });
    return this.getTemplate(key);
  }

  async resetTemplate(
    actor: Actor,
    key: string,
    locale: PreferredLanguage,
  ): Promise<TemplateDetailView> {
    templateOf(key);
    const current = await this.overrides.forTemplate(key);
    if (!current?.[locale]) {
      throw new ConflictError(
        'template-not-overridden',
        'This language already uses the built-in text.',
      );
    }
    await this.addVersion(actor, key, locale, { title: null, body: null, reset: true });
    return this.getTemplate(key);
  }

  async previewTemplate(key: string, body: PreviewTemplateBody): Promise<TemplatePreviewView> {
    const { template } = templateOf(key);
    const unknown = unknownPlaceholders(body, template);
    if (unknown.length > 0) {
      throw new InvalidInputError(
        'template-placeholder-unknown',
        'The text uses placeholders this notification does not have.',
        { placeholders: unknown },
      );
    }
    const merged = applyOverrides(template, {
      [body.locale]: { title: body.title, body: body.body },
    });
    const rendered = renderTemplate(merged, sampleData(template), {
      locale: body.locale,
      timeZone: 'Asia/Karachi',
    });
    const url = `${this.portalBase.replace(/\/+$/, '')}/${body.locale}`;
    const email = buildEmail(rendered, url, body.locale);
    return {
      title: rendered.title,
      body: rendered.body,
      sms: buildSms(rendered, body.locale),
      email: { subject: email.subject, html: email.html },
    };
  }

  private async addVersion(
    actor: Actor,
    key: string,
    locale: PreferredLanguage,
    text: { title: string | null; body: string | null; reset: boolean },
  ): Promise<void> {
    // Two staff saving at once both read the same max version; the unique
    // (key, locale, version) index stops one, who is asked to reload.
    try {
      await this.prisma.$transaction(async (tx) => {
        const last = await tx.notificationTemplateOverride.aggregate({
          where: { templateKey: key, locale },
          _max: { version: true },
        });
        const version = (last._max.version ?? 0) + 1;
        const row = await tx.notificationTemplateOverride.create({
          data: { templateKey: key, locale, version, ...text, createdById: actor.userId },
        });
        await this.audit.record(
          {
            actorId: actor.userId,
            action: text.reset ? 'notification_template.reset' : 'notification_template.updated',
            entityType: 'notification_template',
            entityId: row.id,
            metadata: { templateKey: key, locale, version },
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          'template-changed',
          'Someone else changed this template just now. Reload and try again.',
        );
      }
      throw error;
    }
    this.overrides.invalidate();
  }

  // ── Delivery log ─────────────────────────────────────────────────────────

  private async deliveryWhere(query: DeliveryQuery): Promise<Prisma.DeliveryLogWhereInput | null> {
    let userIds: string[] | null = null;
    if (query.q) {
      userIds = await this.identity.findUserIdsMatching(query.q);
      if (userIds.length === 0) {
        return null;
      }
    }
    const createdAt: Prisma.DateTimeFilter = {};
    if (query.from) createdAt.gte = new Date(`${query.from}T00:00:00+05:00`);
    if (query.to)
      createdAt.lt = new Date(new Date(`${query.to}T00:00:00+05:00`).getTime() + 86_400_000);
    return {
      ...(query.userId ? { userId: query.userId } : {}),
      ...(userIds
        ? { userId: { in: query.userId ? userIds.filter((id) => id === query.userId) : userIds } }
        : {}),
      ...(query.channel ? { channel: query.channel } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.template ? { templateKey: { startsWith: query.template } } : {}),
      ...(query.from || query.to ? { createdAt } : {}),
    };
  }

  async listDeliveries(query: DeliveryQuery): Promise<Page<DeliveryView>> {
    const where = await this.deliveryWhere(query);
    if (!where) {
      return { items: [], nextCursor: null };
    }
    const rows = await this.prisma.deliveryLog.findMany({
      where: { ...where, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: await this.views(page.items), nextCursor: page.nextCursor };
  }

  async getDelivery(deliveryId: string): Promise<DeliveryDetailView> {
    const row = await this.prisma.deliveryLog.findUnique({ where: { id: deliveryId } });
    if (!row) {
      throw new NotFoundError('delivery-not-found', 'The delivery does not exist.');
    }
    const [view] = await this.views([row]);
    const payload = row.payload as DeliveryPayload | null;
    return {
      ...view!,
      title: payload?.title ?? null,
      body: payload?.body ?? null,
      url: payload?.url ?? null,
      nextAttemptAt: row.nextAttemptAt.toISOString(),
    };
  }

  /** Queues a failed or skipped delivery again, keeping its record. */
  async resend(actor: Actor, deliveryId: string): Promise<DeliveryDetailView> {
    const result = await this.resendOne(actor, deliveryId);
    if (!result.ok) {
      throw result.code === 'delivery-not-found'
        ? new NotFoundError('delivery-not-found', 'The delivery does not exist.')
        : new ConflictError(
            'delivery-not-resendable',
            'Only failed or skipped deliveries can be sent again.',
          );
    }
    return this.getDelivery(deliveryId);
  }

  async resendMany(actor: Actor, ids: readonly string[]): Promise<BulkResultView> {
    const results = [];
    for (const id of new Set(ids)) {
      results.push(await this.resendOne(actor, id));
    }
    return { results };
  }

  private async resendOne(
    actor: Actor,
    deliveryId: string,
  ): Promise<{ id: string; ok: boolean; code: string | null }> {
    const row = await this.prisma.deliveryLog.findUnique({
      where: { id: deliveryId },
      select: { status: true, channel: true },
    });
    if (!row) {
      return { id: deliveryId, ok: false, code: 'delivery-not-found' };
    }
    if (!RESENDABLE.has(row.status) || row.channel === 'IN_APP') {
      return { id: deliveryId, ok: false, code: 'delivery-not-resendable' };
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.deliveryLog.updateMany({
        where: { id: deliveryId, status: row.status },
        data: { status: 'QUEUED', attempts: 0, nextAttemptAt: new Date(), lastError: null },
      });
      if (count === 1) {
        await this.audit.record(
          {
            actorId: actor.userId,
            action: 'delivery.resent',
            entityType: 'delivery_log',
            entityId: deliveryId,
            metadata: { previousStatus: row.status, channel: row.channel },
          },
          tx,
        );
      }
      return count === 1;
    });
    return updated
      ? { id: deliveryId, ok: true, code: null }
      : { id: deliveryId, ok: false, code: 'delivery-not-resendable' };
  }

  /** The filtered log as CSV (newest first, capped). */
  async exportDeliveries(actor: Actor, query: DeliveryQuery): Promise<string> {
    const where = await this.deliveryWhere(query);
    const rows = where
      ? await this.prisma.deliveryLog.findMany({
          where,
          orderBy: { id: 'desc' },
          take: CSV_LIMIT,
        })
      : [];
    const views = await this.views(rows);
    await this.audit.record({
      actorId: actor.userId,
      action: 'delivery.exported',
      entityType: 'delivery_log',
      entityId: actor.userId,
      metadata: { rows: views.length, filters: { ...query, cursor: undefined, limit: undefined } },
    });
    return toCsv(
      [
        'id',
        'created_at',
        'recipient',
        'email',
        'channel',
        'template',
        'locale',
        'status',
        'attempts',
        'sent_at',
        'delivered_at',
        'provider_status',
        'last_error',
      ],
      views.map((v) => [
        v.id,
        v.createdAt,
        v.user.name,
        v.user.email,
        v.channel,
        v.templateKey,
        v.locale,
        v.status,
        v.attempts,
        v.sentAt,
        v.deliveredAt,
        v.providerStatus,
        v.lastError,
      ]),
    );
  }

  private async views(rows: readonly DeliveryLog[]): Promise<DeliveryView[]> {
    const contacts = await this.identity.findContacts([...new Set(rows.map((row) => row.userId))]);
    return rows.map((row) => {
      const contact = contacts.get(row.userId);
      return {
        id: row.id,
        user: { id: row.userId, name: contact?.fullName ?? '—', email: contact?.email ?? null },
        channel: row.channel,
        templateKey: row.templateKey,
        locale: row.locale,
        status: row.status,
        attempts: row.attempts,
        lastError: row.lastError,
        providerStatus: row.providerStatus,
        createdAt: row.createdAt.toISOString(),
        sentAt: row.sentAt?.toISOString() ?? null,
        deliveredAt: row.deliveredAt?.toISOString() ?? null,
      };
    });
  }
}
