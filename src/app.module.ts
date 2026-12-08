import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthGuard, AuthModule } from './common/auth/index.js';
import { ProblemDetailsFilter } from './common/errors/problem-details.filter.js';
import { toRequestValidationError } from './common/errors/request-validation.error.js';
import { IdempotencyInterceptor } from './common/http/idempotency.js';
import { serializeRequest } from './common/http/redact-url.js';
import { UserThrottlerGuard } from './common/http/user-throttler.guard.js';
import { type Env, envSchema } from './config/env.js';
import { HealthModule } from './health/health.module.js';
import { CryptoModule } from './infrastructure/crypto/crypto.module.js';
import { EventsModule } from './infrastructure/events/events.module.js';
import { JobsModule } from './infrastructure/jobs/jobs.module.js';
import { LiveKitModule } from './infrastructure/livekit/livekit.module.js';
import { MailModule } from './infrastructure/mail/mail.module.js';
import { NumberingModule } from './infrastructure/numbering/numbering.module.js';
import { PrismaModule } from './infrastructure/prisma/prisma.module.js';
import { SecurityEventsModule } from './infrastructure/security/security-events.js';
import { AccountsModule } from './modules/accounts/index.js';
import { AnnouncementsModule } from './modules/announcements/index.js';
import { AuditModule } from './modules/audit/index.js';
import { BookingModule } from './modules/booking/index.js';
import { CatalogModule } from './modules/catalog/index.js';
import { ClassesModule } from './modules/classes/index.js';
import { CmsModule } from './modules/cms/index.js';
import { FinanceModule } from './modules/finance/index.js';
import { IdentityModule } from './modules/identity/index.js';
import { LearningModule } from './modules/learning/index.js';
import { NotificationsModule } from './modules/notifications/index.js';
import { OnboardingModule } from './modules/onboarding/index.js';
import { ReportingModule } from './modules/reporting/index.js';
import { ReviewsModule } from './modules/reviews/index.js';
import { SchedulingModule } from './modules/scheduling/index.js';
import { SecurityModule } from './modules/security/index.js';
import { SettingsModule } from './modules/settings/index.js';
import { StorageModule } from './modules/storage/index.js';
import { StudentsModule } from './modules/students/index.js';
import { SupportModule } from './modules/support/index.js';
import { TeachersModule } from './modules/teachers/index.js';

const REQUEST_ID_PATTERN = /^[\w.-]{1,128}$/;

/** Reuses a well-formed X-Request-Id from the proxy, or makes one, and echoes it back. */
function requestId(request: IncomingMessage, response: ServerResponse): string {
  const incoming = request.headers['x-request-id'];
  const id =
    typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  response.setHeader('x-request-id', id);
  return id;
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validationSchema: envSchema }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL', { infer: true }),
          genReqId: requestId,
          redact: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.headers["x-qc-proxy-secret"]',
            'req.headers["x-twilio-signature"]',
            // The guardian-consent link token (see redact-url.ts for the URL).
            'req.params.token',
          ],
          serializers: { req: serializeRequest },
          autoLogging: { ignore: (request) => request.url?.startsWith('/health') ?? false },
          ...(config.get('NODE_ENV', { infer: true }) === 'development'
            ? { transport: { target: 'pino-pretty', options: { singleLine: true } } }
            : {}),
        },
      }),
    }),
    // Counters live in Redis when REDIS_URL is set, so every API instance
    // enforces one shared limit; otherwise each process counts on its own.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const redisUrl = config.get('REDIS_URL', { infer: true });
        return {
          throttlers: [
            { ttl: 60_000, limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }) },
          ],
          ...(redisUrl
            ? {
                storage: new ThrottlerStorageRedisService(redisUrl, {
                  keyPrefix: 'throttle:',
                  maxRetriesPerRequest: 2,
                }),
              }
            : {}),
        };
      },
    }),
    PrismaModule,
    SecurityEventsModule,
    CryptoModule,
    JobsModule,
    EventsModule,
    NumberingModule,
    MailModule,
    LiveKitModule,
    AuthModule,
    HealthModule,
    AuditModule,
    SettingsModule,
    IdentityModule,
    StudentsModule,
    OnboardingModule,
    AccountsModule,
    StorageModule,
    TeachersModule,
    SchedulingModule,
    CatalogModule,
    ClassesModule,
    FinanceModule,
    BookingModule,
    LearningModule,
    AnnouncementsModule,
    NotificationsModule,
    SupportModule,
    CmsModule,
    ReviewsModule,
    ReportingModule,
    SecurityModule,
  ],
  providers: [
    // Auth first, so rate limits can key on the user rather than a shared IP.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    {
      provide: APP_PIPE,
      useValue: new StandardSchemaValidationPipe({ exceptionFactory: toRequestValidationError }),
    },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
export class AppModule {}
