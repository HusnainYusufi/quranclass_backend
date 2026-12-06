import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { ClassesFacade, type SessionSummary } from '../../classes/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { PortalLinks } from '../domain/links.js';
import { NotificationWriter } from './notification-writer.js';
import { Recipients } from './recipients.js';

/**
 * The window looks a little back and ahead of `start - offset` so that a late
 * or skipped tick still sends; the dedupe key stops doubles.
 */
const WINDOW_BEFORE_MS = 90_000;
const WINDOW_AFTER_MS = 30_000;

/** Class reminders at notifications.reminderOffsetsMinutes before start (PRD §19). */
@Injectable()
export class RemindersJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(RemindersJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly classes: ClassesFacade,
    private readonly settings: SettingsFacade,
    private readonly writer: NotificationWriter,
    private readonly people: Recipients,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('notifications.reminders', 60_000, () => this.run());
  }

  /** Queues due reminders. Returns how many sessions were reminded. */
  async run(now: Date = new Date()): Promise<number> {
    const offsets = await this.settings.get('notifications.reminderOffsetsMinutes');
    let reminded = 0;
    for (const offset of offsets) {
      const target = now.getTime() + offset * 60_000;
      const sessions = await this.classes.sessionsStartingBetween(
        new Date(target - WINDOW_BEFORE_MS),
        new Date(target + WINDOW_AFTER_MS),
        ['SCHEDULED'],
      );
      for (const session of sessions) {
        if (session.startsAt <= now) {
          continue;
        }
        try {
          await this.remind(session, offset);
          reminded += 1;
        } catch (error) {
          this.logger.error({ err: error, sessionId: session.id, offset }, 'Reminder failed');
        }
      }
    }
    return reminded;
  }

  private async remind(session: SessionSummary, offset: number): Promise<void> {
    const [teacher, learnerSide] = await Promise.all([
      this.people.teacher(session.teacherId),
      this.people.learnerContacts(session.studentId),
    ]);
    await this.prisma.$transaction((tx) =>
      this.writer.send(tx, {
        userIds: [teacher.userId, ...learnerSide],
        template: 'class.reminder',
        data: { startsAt: session.startsAt.toISOString(), minutes: offset },
        link: PortalLinks.classroom(session.id),
        dedupeBase: `reminder:${session.id}:${offset}`,
        sessionId: session.id,
      }),
    );
  }
}
