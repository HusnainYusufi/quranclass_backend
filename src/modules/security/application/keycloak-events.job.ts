import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { isIP } from 'node:net';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { SecurityEventType } from '../../../infrastructure/security/security-events.js';
import { IDENTITY_PROVIDER, type IdentityProvider } from '../../identity/index.js';

const BATCH = 500;
/** On a first run, look back this far for failures. */
const FIRST_RUN_LOOKBACK_MS = 15 * 60_000;
/** Keycloak's code when brute-force protection has locked the account. */
const LOCKED_ERRORS: ReadonlySet<string> = new Set(['user_temporarily_disabled', 'user_disabled']);

/**
 * Copies failed sign-ins from Keycloak's event store into security events
 * (PRD §28), so the alert rules see brute-force attempts. Keycloak itself
 * locks accounts after repeated failures (bruteForceProtected); this makes
 * those lockouts visible to staff. One run at a time across workers.
 */
@Injectable()
export class KeycloakEventsJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(KeycloakEventsJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    @Inject(IDENTITY_PROVIDER) private readonly identity: IdentityProvider,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('security.keycloak-events', 60_000, () => this.run());
  }

  /** Returns how many failures were recorded. */
  async run(): Promise<number> {
    return this.prisma.$transaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext('security.keycloak-events')) AS locked`;
        if (!lock?.locked) {
          return 0;
        }
        const [cursor] = await tx.$queryRaw<{ last: bigint | null }[]>`
          SELECT max((metadata->>'kcTime')::bigint) AS last FROM security_events
          WHERE type IN (${SecurityEventType.LoginFailed}, ${SecurityEventType.LoginLocked})
            AND created_at > now() - interval '7 days'`;
        const since = cursor?.last ? Number(cursor.last) : Date.now() - FIRST_RUN_LOOKBACK_MS;
        let failures;
        try {
          failures = await this.identity.listLoginFailures(since, BATCH);
        } catch (error) {
          this.logger.warn({ err: error }, 'Could not read Keycloak login events');
          return 0;
        }
        if (failures.length === 0) {
          return 0;
        }
        const keycloakIds = [
          ...new Set(failures.map((f) => f.keycloakUserId).filter((id): id is string => !!id)),
        ];
        const users = await tx.user.findMany({
          where: { keycloakId: { in: keycloakIds } },
          select: { id: true, keycloakId: true },
        });
        const byKeycloakId = new Map(users.map((user) => [user.keycloakId, user.id]));
        await tx.securityEvent.createMany({
          data: failures.map((failure) => ({
            type: LOCKED_ERRORS.has(failure.error)
              ? SecurityEventType.LoginLocked
              : SecurityEventType.LoginFailed,
            userId: failure.keycloakUserId
              ? (byKeycloakId.get(failure.keycloakUserId) ?? null)
              : null,
            ipAddress: failure.ipAddress && isIP(failure.ipAddress) ? failure.ipAddress : null,
            metadata: {
              kcTime: failure.time,
              error: failure.error,
              ...(failure.username ? { username: failure.username.slice(0, 200) } : {}),
            },
          })),
        });
        return failures.length;
      },
      { timeout: 30_000 },
    );
  }
}
