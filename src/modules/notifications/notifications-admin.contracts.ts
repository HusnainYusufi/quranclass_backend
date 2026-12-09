import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import {
  DeliveryStatus,
  NotificationChannel,
  PreferredLanguage,
} from '../../generated/prisma/enums.js';

// ── Web Push (signed-in users) ─────────────────────────────────────────────

export const pushConfigSchema = z.object({
  available: z.boolean(),
  /** VAPID public key the browser subscribes with; null while push is off. */
  publicKey: z.string().nullable(),
  /** Browsers this user has subscribed. */
  subscriptions: z.int(),
});
export type PushConfigView = z.infer<typeof pushConfigSchema>;

export const pushSubscribeSchema = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(1_000),
  keys: z.strictObject({
    p256dh: z.string().min(20).max(200),
    auth: z.string().min(8).max(100),
  }),
  /** PushSubscription.expirationTime (epoch milliseconds), when the browser gives one. */
  expirationTime: z.number().int().positive().nullable().optional(),
  userAgent: z.string().max(300).optional(),
});
export type PushSubscribeBody = z.infer<typeof pushSubscribeSchema>;

export const pushUnsubscribeSchema = z.strictObject({ endpoint: z.url().max(1_000) });
export type PushUnsubscribeBody = z.infer<typeof pushUnsubscribeSchema>;

// ── Templates (staff) ───────────────────────────────────────────────────────

const templateText = z.object({ title: z.string(), body: z.string() });

export const templateSummarySchema = z.object({
  key: z.string(),
  channels: z.array(z.enum(NotificationChannel)),
  /** Languages whose text staff changed. */
  overridden: z.array(z.enum(PreferredLanguage)),
  updatedAt: z.iso.datetime().nullable(),
});
export const templateListSchema = z.object({ items: z.array(templateSummarySchema) });
export type TemplateSummaryView = z.infer<typeof templateSummarySchema>;

export const templateVersionSchema = z.object({
  id: z.uuid(),
  locale: z.enum(PreferredLanguage),
  version: z.int(),
  title: z.string().nullable(),
  body: z.string().nullable(),
  reset: z.boolean(),
  createdBy: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.iso.datetime(),
});

export const templateDetailSchema = z.object({
  key: z.string(),
  channels: z.array(z.enum(NotificationChannel)),
  /** Placeholders the text may use, for example "{startsAt}". */
  placeholders: z.array(z.string()),
  builtIn: z.object({ en: templateText, ur: templateText }),
  /** Staff text in force per language; null means the built-in text. */
  current: z.object({ en: templateText.nullable(), ur: templateText.nullable() }),
  history: z.array(templateVersionSchema),
});
export type TemplateDetailView = z.infer<typeof templateDetailSchema>;

const titleText = z.string().trim().min(1).max(200);
const bodyText = z.string().trim().min(1).max(2_000);

export const saveTemplateSchema = z.strictObject({ title: titleText, body: bodyText });
export type SaveTemplateBody = z.infer<typeof saveTemplateSchema>;

export const previewTemplateSchema = z.strictObject({
  locale: z.enum(PreferredLanguage),
  title: titleText,
  body: bodyText,
});
export type PreviewTemplateBody = z.infer<typeof previewTemplateSchema>;

export const templatePreviewSchema = z.object({
  title: z.string(),
  body: z.string(),
  sms: z.string(),
  email: z.object({ subject: z.string(), html: z.string() }),
});
export type TemplatePreviewView = z.infer<typeof templatePreviewSchema>;

export const templateKeyParam = z.string().regex(/^[a-z0-9_.-]{3,100}$/);
export const localeParam = z.enum(PreferredLanguage);

// ── Delivery history (staff) ────────────────────────────────────────────────

export const deliveryQuerySchema = pageQuerySchema.extend({
  /** Name, email or phone of the recipient. */
  q: z.string().trim().min(2).max(100).optional(),
  userId: z.uuid().optional(),
  channel: z.enum(NotificationChannel).optional(),
  status: z.enum(DeliveryStatus).optional(),
  template: z.string().trim().min(2).max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type DeliveryQuery = z.infer<typeof deliveryQuerySchema>;

export const deliverySchema = z.object({
  id: z.uuid(),
  user: z.object({ id: z.uuid(), name: z.string(), email: z.string().nullable() }),
  channel: z.enum(NotificationChannel),
  templateKey: z.string(),
  locale: z.enum(PreferredLanguage),
  status: z.enum(DeliveryStatus),
  attempts: z.int(),
  lastError: z.string().nullable(),
  providerStatus: z.string().nullable(),
  createdAt: z.iso.datetime(),
  sentAt: z.iso.datetime().nullable(),
  deliveredAt: z.iso.datetime().nullable(),
});
export type DeliveryView = z.infer<typeof deliverySchema>;
export const deliveryPageSchema = pageSchema(deliverySchema);

export const deliveryDetailSchema = deliverySchema.extend({
  title: z.string().nullable(),
  body: z.string().nullable(),
  url: z.string().nullable(),
  nextAttemptAt: z.iso.datetime(),
});
export type DeliveryDetailView = z.infer<typeof deliveryDetailSchema>;

export const resendManySchema = z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) });
export type ResendManyBody = z.infer<typeof resendManySchema>;

export const bulkResultSchema = z.object({
  results: z.array(z.object({ id: z.uuid(), ok: z.boolean(), code: z.string().nullable() })),
});
export type BulkResultView = z.infer<typeof bulkResultSchema>;

// ── Integrations (staff) ────────────────────────────────────────────────────

export const IntegrationKey = [
  'email',
  'sms',
  'push',
  'whatsapp',
  'clamav',
  'livekit',
  'storage',
  'keycloak',
  'redis',
  'sentry',
] as const;

export const integrationSchema = z.object({
  key: z.enum(IntegrationKey),
  /** off: not set up; ok: reachable; down: set up but failing; unknown: not checked. */
  state: z.enum(['off', 'ok', 'down', 'unknown']),
  /** Provider or mode, for example "twilio" or "log". */
  mode: z.string(),
  detail: z.string().nullable(),
  /** Delivery counts for the last 24 hours, for sending channels. */
  last24h: z
    .object({ sent: z.int(), failed: z.int(), skipped: z.int(), queued: z.int() })
    .nullable(),
  lastError: z.object({ at: z.iso.datetime(), message: z.string() }).nullable(),
  testable: z.boolean(),
});
export const integrationListSchema = z.object({
  items: z.array(integrationSchema),
  checkedAt: z.iso.datetime(),
});
export type IntegrationView = z.infer<typeof integrationSchema>;
export type IntegrationListView = z.infer<typeof integrationListSchema>;

export const integrationTestSchema = z.strictObject({
  channel: z.enum(['email', 'sms', 'push', 'whatsapp']),
});
export type IntegrationTestBody = z.infer<typeof integrationTestSchema>;

export const integrationTestResultSchema = z.object({
  ok: z.boolean(),
  /** Where it went, masked, for example "a***@example.com". */
  target: z.string().nullable(),
  detail: z.string().nullable(),
});
export type IntegrationTestResultView = z.infer<typeof integrationTestResultSchema>;
