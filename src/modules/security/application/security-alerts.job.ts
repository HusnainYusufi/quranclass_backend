import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { SecurityEventType } from '../../../infrastructure/security/security-events.js';
import { SettingsFacade } from '../../settings/index.js';
import {
  ALERT_RULES,
  type InstantRule,
  type SubjectCount,
  subjectsToAlert,
  type ThresholdRule,
} from '../domain/alert-rules.js';

/** Instant-rule events older than this are not alerted on (avoids a flood after downtime). */
const INSTANT_LOOKBACK = '1 day';
const INSTANT_BATCH = 50;

interface CountRow {
  subject: string;
  user_id: string | null;
  count: bigint;
}

interface EventRow {
  id: string;
  user_id: string | null;
}

/**
 * Raises staff alerts from security events (PRD §28). Runs every minute; each
 * alert is an `alert.raised` security event plus a `security.alert` domain
 * event that notifies holders of audit.read. One run at a time across
 * workers (advisory lock); a subject is alerted at most once per rule per
 * window.
 */
@Injectable()
export class SecurityAlertsJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(SecurityAlertsJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly events: EventBus,
    private readonly settings: SettingsFacade,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('security.alerts', 60_000, () => this.run());
  }

  /** Evaluates every rule once. Returns how many alerts were raised. */
  async run(): Promise<number> {
    const windowMinutes = await this.settings.get('security.alertWindowMinutes');
    const thresholds = await this.thresholds();
    return this.prisma.$transaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext('security.alerts')) AS locked`;
        if (!lock?.locked) {
          return 0;
        }
        let raised = 0;
        for (const rule of ALERT_RULES) {
          raised +=
            rule.kind === 'threshold'
              ? await this.evaluateThreshold(tx, rule, thresholds(rule), windowMinutes)
              : await this.evaluateInstant(tx, rule, windowMinutes);
        }
        if (raised > 0) {
          this.logger.warn({ raised }, 'Security alerts raised');
        }
        return raised;
      },
      { timeout: 30_000 },
    );
  }

  private async thresholds(): Promise<(rule: ThresholdRule) => number> {
    const [failedLogin, otpFailure, accessDenied] = await Promise.all([
      this.settings.get('security.failedLoginThreshold'),
      this.settings.get('security.otpFailureThreshold'),
      this.settings.get('security.accessDeniedThreshold'),
    ]);
    const bySetting = {
      'security.failedLoginThreshold': failedLogin,
      'security.otpFailureThreshold': otpFailure,
      'security.accessDeniedThreshold': accessDenied,
    } as const;
    return (rule) =>
      typeof rule.threshold === 'number' ? rule.threshold : bySetting[rule.threshold];
  }

  private async evaluateThreshold(
    tx: Tx,
    rule: ThresholdRule,
    threshold: number,
    windowMinutes: number,
  ): Promise<number> {
    const rows = await tx.$queryRaw<CountRow[]>`
      SELECT coalesce(user_id::text, host(ip_address), 'unknown') AS subject,
             user_id::text AS user_id, count(*) AS count
      FROM security_events
      WHERE type = ${rule.eventType}
        AND created_at > now() - make_interval(mins => ${windowMinutes})
      GROUP BY 1, 2
      HAVING count(*) >= ${threshold}`;
    if (rows.length === 0) {
      return 0;
    }
    const alerted = await tx.$queryRaw<{ subject: string }[]>`
      SELECT metadata->>'subject' AS subject FROM security_events
      WHERE type = ${SecurityEventType.AlertRaised}
        AND metadata->>'rule' = ${rule.key}
        AND created_at > now() - make_interval(mins => ${windowMinutes})`;
    const counts: SubjectCount[] = rows.map((row) => ({
      subject: row.subject,
      userId: row.user_id,
      count: Number(row.count),
    }));
    const due = subjectsToAlert(counts, threshold, new Set(alerted.map((row) => row.subject)));
    for (const entry of due) {
      await this.raise(tx, rule.key, entry.userId, entry.count, windowMinutes, {
        subject: entry.subject,
      });
    }
    return due.length;
  }

  private async evaluateInstant(tx: Tx, rule: InstantRule, windowMinutes: number): Promise<number> {
    const pending = await tx.$queryRaw<EventRow[]>`
      SELECT e.id::text AS id, e.user_id::text AS user_id FROM security_events e
      WHERE e.type = ${rule.eventType}
        AND e.created_at > now() - ${INSTANT_LOOKBACK}::interval
        AND NOT EXISTS (
          SELECT 1 FROM security_events a
          WHERE a.type = ${SecurityEventType.AlertRaised}
            AND a.metadata->>'sourceEventId' = e.id::text
        )
      ORDER BY e.created_at
      LIMIT ${INSTANT_BATCH}`;
    for (const event of pending) {
      await this.raise(tx, rule.key, event.user_id, 1, windowMinutes, {
        subject: event.user_id ?? event.id,
        sourceEventId: event.id,
      });
    }
    return pending.length;
  }

  private async raise(
    tx: Tx,
    rule: string,
    subjectUserId: string | null,
    count: number,
    windowMinutes: number,
    extra: Record<string, string>,
  ): Promise<void> {
    const alert = await tx.securityEvent.create({
      data: {
        type: SecurityEventType.AlertRaised,
        userId: subjectUserId,
        metadata: { rule, count, windowMinutes, ...extra },
      },
    });
    await this.events.publish(tx, 'security.alert', {
      rule,
      subjectUserId,
      count,
      windowMinutes,
      securityEventId: alert.id,
    });
  }
}
