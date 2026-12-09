import { randomBytes } from 'node:crypto';

/** Database the global setup migrates; spec files clone it. */
export const TEMPLATE_DATABASE = 'quranclass_e2e_template';

export const KEYCLOAK_URL = 'http://keycloak.e2e.invalid';
export const KEYCLOAK_REALM = 'quranclass';
export const KEYCLOAK_AUDIENCE = 'quranclass-api';
export const ISSUER = `${KEYCLOAK_URL}/realms/${KEYCLOAK_REALM}`;

/** Nothing listens here, so a stray call to S3 or LiveKit fails fast instead of hanging. */
const UNREACHABLE = 'http://127.0.0.1:9';

const key = () => randomBytes(32).toString('base64');

/**
 * Every variable the API reads, set explicitly so a developer's `.env`
 * (which ConfigModule also reads) cannot change what the tests run against.
 * Blank values count as unset for the optional variables.
 */
export function testEnv(databaseUrl: string): Record<string, string> {
  return {
    NODE_ENV: 'test',
    LOG_LEVEL: process.env['E2E_LOG_LEVEL'] ?? 'fatal',
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: 'http://localhost:3300',
    PORTAL_URL: 'http://localhost:3300',
    API_PUBLIC_URL: 'http://localhost:4000',
    KEYCLOAK_URL,
    KEYCLOAK_REALM,
    KEYCLOAK_AUDIENCE,
    KEYCLOAK_PORTAL_CLIENT_ID: 'quranclass-portal',
    KEYCLOAK_ADMIN_CLIENT_ID: 'quranclass-backend',
    KEYCLOAK_ADMIN_CLIENT_SECRET: 'e2e-not-used',
    BOOTSTRAP_SUPER_ADMIN_EMAILS: '',
    STAFF_MFA_REQUIRED: 'false',
    STAFF_MFA_ACR_VALUES: '2',
    FIELD_ENCRYPTION_KEYS: `v1:${key()}`,
    FIELD_INDEX_KEY: key(),
    S3_ENDPOINT: UNREACHABLE,
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'quranclass-e2e',
    S3_ACCESS_KEY_ID: 'e2e',
    S3_SECRET_ACCESS_KEY: 'e2e-secret',
    S3_FORCE_PATH_STYLE: 'true',
    FILE_SCAN_MODE: 'skip',
    SMS_PROVIDER: 'log',
    MAIL_PROVIDER: 'log',
    SMTP_URL: 'smtp://127.0.0.1:9',
    MAIL_FROM: 'Quran Class <no-reply@quranclass.local>',
    VAPID_PUBLIC_KEY: '',
    VAPID_PRIVATE_KEY: '',
    WHATSAPP_PROVIDER: 'off',
    TWILIO_WHATSAPP_FROM: '',
    TWILIO_WHATSAPP_CONTENT_SID_EN: '',
    TWILIO_WHATSAPP_CONTENT_SID_UR: '',
    REDIS_URL: '',
    RATE_LIMIT_PER_MINUTE: '100000',
    LIVEKIT_URL: UNREACHABLE,
    LIVEKIT_PUBLIC_URL: 'ws://127.0.0.1:9',
    LIVEKIT_API_KEY: 'e2ekey',
    LIVEKIT_API_SECRET: 'e2e-livekit-secret-0123456789abcdef',
    RUN_JOBS: 'false',
    ATTENDANCE_RECONCILE: 'false',
    METRICS_TOKEN: '',
    METRICS_PORT: '',
    SENTRY_DSN: '',
    SENTRY_ENVIRONMENT: '',
    APP_VERSION: '',
  };
}

/** Optional variables without a blank-means-unset rule: removed rather than blanked. */
export const UNSET_VARIABLES = [
  'PORTAL_PROXY_SECRET',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_API_KEY_SID',
  'TWILIO_API_KEY_SECRET',
  'TWILIO_MESSAGING_SERVICE_SID',
  'TWILIO_FROM',
] as const;
