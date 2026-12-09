import { z } from 'zod';

const commaSeparatedList = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0),
);

const booleanString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

/** Treats `NAME=` (blank in an env file) as unset, so optional values can be left empty. */
const blankToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** 32 random bytes, base64-encoded. Generate with `openssl rand -base64 32`. */
const base64Key = z.string().refine((value) => Buffer.from(value, 'base64').length === 32, {
  message: 'Must be 32 bytes, base64-encoded (openssl rand -base64 32).',
});

/** "v1:<base64 key>,v2:<base64 key>". The first entry encrypts; all entries decrypt. */
const encryptionKeys = z
  .string()
  .transform((value, context) => {
    const keys = new Map<string, Buffer>();
    for (const entry of value.split(',').map((item) => item.trim())) {
      const [version, key] = entry.split(':');
      const bytes = key ? Buffer.from(key, 'base64') : Buffer.alloc(0);
      if (!version || !/^v\d+$/.test(version) || bytes.length !== 32 || keys.has(version)) {
        context.addIssue({
          code: 'custom',
          message: 'Use "v1:<32 bytes base64>[,v2:...]" with unique versions.',
        });
        return z.NEVER;
      }
      keys.set(version, bytes);
    }
    return keys;
  })
  .refine((keys) => keys.size > 0, 'At least one key is required.');

/**
 * Every environment variable the API reads. ConfigModule validates
 * process.env against this schema at startup; the process exits on the first
 * boot with missing or malformed configuration.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /** Origins allowed by CORS, comma-separated. */
    CORS_ORIGINS: commaSeparatedList,
    /** Where Keycloak sends people after they finish an emailed action. */
    PORTAL_URL: z.url(),
    /** Public base URL of this API, used to build stable links such as teacher photos. */
    API_PUBLIC_URL: z.url(),

    /** Keycloak base URL, without the realm path. */
    KEYCLOAK_URL: z.url(),
    KEYCLOAK_REALM: z.string().min(1),
    /** Audience the API requires in access tokens. */
    KEYCLOAK_AUDIENCE: z.string().min(1).default('quranclass-api'),
    KEYCLOAK_PORTAL_CLIENT_ID: z.string().min(1),
    /** Service-account client the API uses for Keycloak admin calls. */
    KEYCLOAK_ADMIN_CLIENT_ID: z.string().min(1),
    KEYCLOAK_ADMIN_CLIENT_SECRET: z.string().min(1),

    /** Verified emails that become super admins on first login. */
    BOOTSTRAP_SUPER_ADMIN_EMAILS: commaSeparatedList.default([]),
    /** Refuse staff permissions unless the token shows a second factor (PRD §28). */
    STAFF_MFA_REQUIRED: booleanString,
    /** `acr` claim values that mean the login used a second factor. */
    STAFF_MFA_ACR_VALUES: commaSeparatedList.default(['2']),

    /** Keys for encrypting CNIC and account numbers (PRD §28). */
    FIELD_ENCRYPTION_KEYS: encryptionKeys,
    /** Key for blind indexes and OTP hashes. */
    FIELD_INDEX_KEY: base64Key,

    /** S3-compatible object storage (Contabo in production, MinIO in development). */
    S3_ENDPOINT: z.url(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: z.string().min(3),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_FORCE_PATH_STYLE: booleanString,
    /** "skip" marks uploads clean without scanning; development and test only. */
    FILE_SCAN_MODE: z.enum(['skip', 'clamav']).default('clamav'),
    /** clamd TCP endpoint used when FILE_SCAN_MODE=clamav. */
    CLAMAV_HOST: z.string().min(1).default('localhost'),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65_535).default(3310),
    /** Socket timeout for one scan, in milliseconds. */
    CLAMAV_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(600_000).default(120_000),

    /** "log" prints codes to the log instead of sending SMS; development and test only. */
    SMS_PROVIDER: z.enum(['log', 'twilio']).default('log'),
    /** Twilio account. The auth token also validates delivery-status callbacks. */
    TWILIO_ACCOUNT_SID: z
      .string()
      .regex(/^AC\w{32}$/)
      .optional(),
    TWILIO_AUTH_TOKEN: z.string().min(16).optional(),
    /** Optional API key used to send instead of the auth token (recommended). */
    TWILIO_API_KEY_SID: z
      .string()
      .regex(/^SK\w{32}$/)
      .optional(),
    TWILIO_API_KEY_SECRET: z.string().min(16).optional(),
    /** Sender: a Messaging Service (preferred) or a sender number / alphanumeric ID. */
    TWILIO_MESSAGING_SERVICE_SID: z
      .string()
      .regex(/^MG\w{32}$/)
      .optional(),
    TWILIO_FROM: z.string().min(2).max(20).optional(),

    /**
     * Shared secret the portal server sends with each API call so the API can
     * trust the browser's IP it forwards (rate limits, audit). Required in
     * production. Generate with `openssl rand -base64 32`.
     */
    PORTAL_PROXY_SECRET: z.string().min(32).optional(),
    /** Express "trust proxy" setting: which hops may set X-Forwarded-For (the edge proxy). */
    TRUST_PROXY: z.string().min(1).default('loopback, uniquelocal'),

    /** Email: "smtp" sends through SMTP_URL (Mailpit in development); "log" only logs. */
    MAIL_PROVIDER: z.enum(['smtp', 'log']).default('smtp'),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).default('smtp://localhost:1026'),
    MAIL_FROM: z.string().min(3).default('Quran Class <no-reply@quranclass.local>'),

    /**
     * Web Push (PRD §19). Generate a key pair once with
     * `npx web-push generate-vapid-keys`; push is off until both keys are set.
     */
    VAPID_PUBLIC_KEY: z.preprocess(blankToUndefined, z.string().min(40).optional()),
    VAPID_PRIVATE_KEY: z.preprocess(blankToUndefined, z.string().min(20).optional()),
    /** Contact the push services may use: "mailto:ops@example.com" or an https URL. */
    VAPID_SUBJECT: z
      .string()
      .regex(/^(mailto:|https:\/\/)/)
      .default('mailto:no-reply@quranclass.local'),

    /**
     * WhatsApp (PRD §19): "off", or "twilio" through the Twilio account above.
     * Business-initiated WhatsApp messages must use a template Meta approved:
     * one generic template per language with variables {{1}} title, {{2}} body, {{3}} link.
     */
    WHATSAPP_PROVIDER: z.enum(['off', 'twilio']).default('off'),
    /** WhatsApp sender, for example "whatsapp:+923001234567". */
    TWILIO_WHATSAPP_FROM: z.preprocess(
      blankToUndefined,
      z
        .string()
        .regex(/^whatsapp:\+\d{8,15}$/)
        .optional(),
    ),
    TWILIO_WHATSAPP_CONTENT_SID_EN: z.preprocess(
      blankToUndefined,
      z
        .string()
        .regex(/^HX\w{32}$/)
        .optional(),
    ),
    TWILIO_WHATSAPP_CONTENT_SID_UR: z.preprocess(
      blankToUndefined,
      z
        .string()
        .regex(/^HX\w{32}$/)
        .optional(),
    ),

    /**
     * Redis for shared rate-limit counters, so several API instances enforce
     * one limit. Unset: counters live in each process (development, tests).
     */
    REDIS_URL: z.preprocess(blankToUndefined, z.url({ protocol: /^rediss?$/ }).optional()),
    /**
     * Requests per minute for one signed-in user (or one IP when signed out),
     * across all routes without their own limit. Raise it only for load or
     * browser test runs that open many pages a minute as one account.
     */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(100_000).default(120),

    /** LiveKit server API (HTTP) for the backend, and the WebSocket URL for clients. */
    LIVEKIT_URL: z.url(),
    LIVEKIT_PUBLIC_URL: z.url({ protocol: /^wss?$/ }),
    LIVEKIT_API_KEY: z.string().min(3),
    LIVEKIT_API_SECRET: z.string().min(32),

    /** Run background jobs (outbox, sweepers, reminders) in this process. */
    RUN_JOBS: booleanString,

    /**
     * Cross-check live attendance with LiveKit's participant list (ARCHITECTURE §5.7).
     * Only turn off for scripted tests that post synthetic webhooks without real participants.
     */
    ATTENDANCE_RECONCILE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),

    /** Bearer token Prometheus sends to GET /metrics; without it, metrics are off in production. */
    METRICS_TOKEN: z.preprocess(blankToUndefined, z.string().min(32).optional()),
    /** Worker only: port of its private /metrics and /health/live server. */
    METRICS_PORT: z.preprocess(
      blankToUndefined,
      z.coerce.number().int().min(1).max(65_535).optional(),
    ),
    /** Sentry error tracking; off unless set (read by src/instrument.ts before boot). */
    SENTRY_DSN: z.preprocess(blankToUndefined, z.url().optional()),
    SENTRY_ENVIRONMENT: z.preprocess(blankToUndefined, z.string().min(1).optional()),
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0),
    /** Release tag (the image tag), reported to Sentry. */
    APP_VERSION: z.preprocess(blankToUndefined, z.string().min(1).optional()),
  })
  .superRefine((env, context) => {
    if (env.SMS_PROVIDER === 'twilio') {
      const missing: [boolean, string, string][] = [
        [!env.TWILIO_ACCOUNT_SID, 'TWILIO_ACCOUNT_SID', 'Required when SMS_PROVIDER=twilio.'],
        [
          !env.TWILIO_AUTH_TOKEN,
          'TWILIO_AUTH_TOKEN',
          'Required when SMS_PROVIDER=twilio (it also validates delivery callbacks).',
        ],
        [
          !env.TWILIO_MESSAGING_SERVICE_SID && !env.TWILIO_FROM,
          'TWILIO_MESSAGING_SERVICE_SID',
          'Set TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM.',
        ],
        [
          Boolean(env.TWILIO_API_KEY_SID) !== Boolean(env.TWILIO_API_KEY_SECRET),
          'TWILIO_API_KEY_SECRET',
          'Set both TWILIO_API_KEY_SID and TWILIO_API_KEY_SECRET, or neither.',
        ],
      ];
      for (const [isMissing, path, message] of missing) {
        if (isMissing) {
          context.addIssue({ code: 'custom', path: [path], message });
        }
      }
    }
    if (env.WHATSAPP_PROVIDER === 'twilio') {
      const missing: [boolean, string][] = [
        [!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN, 'TWILIO_ACCOUNT_SID'],
        [!env.TWILIO_WHATSAPP_FROM, 'TWILIO_WHATSAPP_FROM'],
        [!env.TWILIO_WHATSAPP_CONTENT_SID_EN, 'TWILIO_WHATSAPP_CONTENT_SID_EN'],
        [!env.TWILIO_WHATSAPP_CONTENT_SID_UR, 'TWILIO_WHATSAPP_CONTENT_SID_UR'],
      ];
      for (const [isMissing, path] of missing) {
        if (isMissing) {
          context.addIssue({
            code: 'custom',
            path: [path],
            message: 'Required when WHATSAPP_PROVIDER=twilio.',
          });
        }
      }
    }
    if (Boolean(env.VAPID_PUBLIC_KEY) !== Boolean(env.VAPID_PRIVATE_KEY)) {
      context.addIssue({
        code: 'custom',
        path: ['VAPID_PRIVATE_KEY'],
        message: 'Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither.',
      });
    }
    if (env.NODE_ENV !== 'production') {
      return;
    }
    const unsafe: [boolean, string, string][] = [
      [!env.STAFF_MFA_REQUIRED, 'STAFF_MFA_REQUIRED', 'Staff MFA must be required in production.'],
      [env.FILE_SCAN_MODE === 'skip', 'FILE_SCAN_MODE', 'Uploads must be scanned in production.'],
      [env.SMS_PROVIDER === 'log', 'SMS_PROVIDER', 'Configure a real SMS provider in production.'],
      [env.MAIL_PROVIDER === 'log', 'MAIL_PROVIDER', 'Email must be sent in production.'],
      [
        !env.PORTAL_PROXY_SECRET,
        'PORTAL_PROXY_SECRET',
        'Set a portal proxy secret so public rate limits apply per visitor, not per portal server.',
      ],
      [
        env.LIVEKIT_API_KEY === 'devkey',
        'LIVEKIT_API_KEY',
        'Use real LiveKit credentials in production.',
      ],
    ];
    for (const [isUnsafe, path, message] of unsafe) {
      if (isUnsafe) {
        context.addIssue({ code: 'custom', path: [path], message });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Issuer of access tokens for the configured realm. */
export function keycloakIssuer(env: Pick<Env, 'KEYCLOAK_URL' | 'KEYCLOAK_REALM'>): string {
  return `${env.KEYCLOAK_URL.replace(/\/+$/, '')}/realms/${env.KEYCLOAK_REALM}`;
}
