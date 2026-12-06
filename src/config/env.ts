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

    /** "log" prints codes to the log instead of sending SMS; development and test only. */
    SMS_PROVIDER: z.enum(['log']).default('log'),

    /** Email: "smtp" sends through SMTP_URL (Mailpit in development); "log" only logs. */
    MAIL_PROVIDER: z.enum(['smtp', 'log']).default('smtp'),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).default('smtp://localhost:1026'),
    MAIL_FROM: z.string().min(3).default('Quran Class <no-reply@quranclass.local>'),

    /** LiveKit server API (HTTP) for the backend, and the WebSocket URL for clients. */
    LIVEKIT_URL: z.url(),
    LIVEKIT_PUBLIC_URL: z.url({ protocol: /^wss?$/ }),
    LIVEKIT_API_KEY: z.string().min(3),
    LIVEKIT_API_SECRET: z.string().min(32),

    /** Run background jobs (outbox, sweepers, reminders) in this process. */
    RUN_JOBS: booleanString,
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') {
      return;
    }
    const unsafe: [boolean, string, string][] = [
      [!env.STAFF_MFA_REQUIRED, 'STAFF_MFA_REQUIRED', 'Staff MFA must be required in production.'],
      [env.FILE_SCAN_MODE === 'skip', 'FILE_SCAN_MODE', 'Uploads must be scanned in production.'],
      [env.SMS_PROVIDER === 'log', 'SMS_PROVIDER', 'Configure a real SMS provider in production.'],
      [env.MAIL_PROVIDER === 'log', 'MAIL_PROVIDER', 'Email must be sent in production.'],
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
