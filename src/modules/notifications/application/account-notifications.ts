import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EventPayload, EventType } from '../../../common/events/event-types.js';
import type { Env } from '../../../config/env.js';
import { EventBus, type EventContext } from '../../../infrastructure/events/event-bus.js';
import { MailSender } from '../../../infrastructure/mail/mail-sender.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade, SMS_SENDER, type SmsSender } from '../../identity/index.js';
import { type GuardianInvitation, StudentsFacade } from '../../students/index.js';
import { portalUrl } from '../domain/delivery-policy.js';
import { PortalLinks as L } from '../domain/links.js';
import { buildEmail, renderTemplate, type TemplateData } from '../domain/render.js';
import { TEMPLATES, type TemplateKey } from '../domain/templates.js';
import { NotificationWriter } from './notification-writer.js';

type Notify = (
  template: TemplateKey,
  userIds: readonly (string | null | undefined)[],
  data: TemplateData,
  link: string | null,
) => Promise<number>;

/**
 * Guardian confirmation and account status notifications (PRD §5, §19, §28).
 * A minor's guardian may have no account yet, so their link is emailed and
 * texted directly to the contact the learner gave, not through the writer.
 */
@Injectable()
export class AccountNotifications implements OnModuleInit {
  private readonly logger = new Logger(AccountNotifications.name);
  private readonly portalBase: string;

  constructor(
    private readonly bus: EventBus,
    private readonly writer: NotificationWriter,
    private readonly students: StudentsFacade,
    private readonly identity: IdentityFacade,
    private readonly mail: MailSender,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    config: ConfigService<Env, true>,
  ) {
    this.portalBase = config.get('PORTAL_URL', { infer: true });
  }

  onModuleInit(): void {
    this.on('student.guardian_consent_requested', async (p, notify) => {
      const invitation = await this.students.guardianInvitation(p.requestId);
      if (!invitation) {
        return; // Answered, replaced or expired before the dispatcher got here.
      }
      // Database writes first: a retry after a failed send must not repeat them.
      await notify(
        'student.guardian_request_pending',
        [invitation.accountUserId],
        { learnerName: invitation.learnerName },
        L.guardianRequests(),
      );
      await this.sendInvitation(invitation);
    });

    this.on('student.guardian_consent_decided', async (p, notify) => {
      const guardian = p.guardianUserId
        ? (await this.identity.findContacts([p.guardianUserId])).get(p.guardianUserId)
        : undefined;
      await notify(
        p.granted ? 'student.guardian_consent_granted' : 'student.guardian_consent_declined',
        [p.studentUserId],
        { guardianName: guardian?.fullName ?? '' },
        p.granted ? L.learnerHome() : L.settings(),
      );
    });

    this.on('account.status_changed', async (p, notify) => {
      switch (p.status) {
        case 'SUSPENDED':
          await notify('account.suspended', [p.userId], {}, L.contact());
          return;
        case 'DEACTIVATED':
          await notify(
            p.byStaff ? 'account.deactivated' : 'account.closed',
            [p.userId],
            {},
            L.contact(),
          );
          return;
        case 'ACTIVE':
          await notify('account.reactivated', [p.userId], {}, null);
          return;
      }
    });
  }

  /**
   * Emails and texts the guardian. A channel that fails is logged; only when
   * every channel fails does the handler throw, so the outbox retries without
   * sending anyone the same link twice.
   */
  private async sendInvitation(invitation: GuardianInvitation): Promise<void> {
    const context = { locale: invitation.locale, timeZone: invitation.timeZone };
    const data: TemplateData = {
      learnerName: invitation.learnerName,
      expiresAt: invitation.expiresAt.toISOString(),
    };
    const url = portalUrl(this.portalBase, invitation.locale, invitation.path);
    const attempts: Promise<void>[] = [];
    if (invitation.email) {
      const rendered = renderTemplate(TEMPLATES['student.guardian_consent_request'], data, context);
      const to = invitation.email;
      attempts.push(
        this.mail.send({ to, ...buildEmail(rendered, url, invitation.locale, 'invitation') }),
      );
    }
    if (invitation.phone) {
      const rendered = renderTemplate(
        TEMPLATES['student.guardian_consent_request.sms'],
        data,
        context,
      );
      const brand = invitation.locale === 'ur' ? 'قرآن کلاس' : 'Quran Class';
      // The link must survive whole, so no trimming as buildSms does.
      const text = `${brand}: ${rendered.body} ${url}`;
      const to = invitation.phone;
      attempts.push(this.sms.send(to, text).then(() => undefined));
    }
    const results = await Promise.allSettled(attempts);
    const failures = results.filter((result) => result.status === 'rejected');
    for (const failure of failures) {
      this.logger.warn({ err: failure.reason }, 'Guardian invitation channel failed');
    }
    if (attempts.length > 0 && failures.length === attempts.length) {
      throw new Error('Every channel for the guardian invitation failed');
    }
  }

  private on<T extends EventType>(
    type: T,
    handler: (payload: EventPayload<T>, notify: Notify, tx: Tx) => Promise<void>,
  ): void {
    this.bus.subscribe(type, `notifications.accounts.${type}`, async (payload, tx, context) => {
      await handler(payload, this.notifier(tx, context), tx);
    });
  }

  private notifier(tx: Tx, context: EventContext): Notify {
    return (template, userIds, data, link) =>
      this.writer.send(tx, {
        userIds,
        template,
        data,
        link,
        dedupeBase: `${context.eventId}:${template}`,
      });
  }
}
