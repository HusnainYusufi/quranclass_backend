import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { EventPayload, EventType } from '../../../common/events/event-types.js';
import { EventBus, type EventContext } from '../../../infrastructure/events/event-bus.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade } from '../../identity/index.js';
import { PortalLinks as L } from '../domain/links.js';
import type { TemplateData } from '../domain/render.js';
import type { TemplateKey } from '../domain/templates.js';
import { NotificationWriter } from './notification-writer.js';
import { Recipients } from './recipients.js';

type Notify = (
  template: TemplateKey,
  userIds: readonly (string | null | undefined)[],
  data: TemplateData,
  link: string | null,
) => Promise<number>;

/**
 * Notifications for the Ustad lifecycle (PRD §6, §17, §19, §20): application
 * outcomes, interview changes, suspension and its effect on families, rank
 * changes and change requests. Same contract as EventNotifications: each
 * handler runs once per event in the outbox transaction.
 */
@Injectable()
export class TeacherLifecycleNotifications implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly writer: NotificationWriter,
    private readonly people: Recipients,
    private readonly identity: IdentityFacade,
  ) {}

  onModuleInit(): void {
    this.on('teacher_application.documents_requested', async (p, notify) => {
      await notify(
        'teacher_application.documents_requested',
        [p.userId],
        { note: p.note },
        L.ustadApplication(),
      );
    });

    this.on('teacher_application.rejected', async (p, notify) => {
      await notify(
        'teacher_application.rejected',
        [p.userId],
        { reason: p.reason, reapplyAt: p.reapplyAvailableFrom },
        L.ustadApplication(),
      );
    });

    this.on('interview.cancelled', async (p, notify) => {
      if (!p.byRejection) {
        await notify(
          p.noShow ? 'interview.missed.applicant' : 'interview.cancelled.applicant',
          [p.applicantUserId],
          { scheduledAt: p.scheduledAt, reason: p.reason },
          L.ustadApplication(),
        );
      }
      if (!p.noShow) {
        const applicant = await this.identity.findContacts([p.applicantUserId]);
        await notify(
          'interview.cancelled.interviewer',
          [p.interviewerId],
          {
            scheduledAt: p.scheduledAt,
            applicantName: applicant.get(p.applicantUserId)?.fullName ?? '',
          },
          L.adminInterviews(),
        );
      }
    });

    this.on('teacher.status_changed', async (p, notify) => {
      const data = { reason: p.reason ?? '' };
      switch (p.to) {
        case 'SUSPENDED':
          // Safeguarding: no details that could compromise the investigation.
          await notify(
            p.safeguarding ? 'teacher.suspended.safeguarding' : 'teacher.suspended',
            [p.userId],
            data,
            L.ustadHome(),
          );
          return;
        case 'DEACTIVATED':
          await notify('teacher.deactivated', [p.userId], data, L.ustadEarnings());
          return;
        case 'ACTIVE':
        case 'PENDING_AGREEMENT':
          if (p.from === 'SUSPENDED') {
            await notify('teacher.reinstated', [p.userId], {}, L.ustadProfile());
          }
          return;
      }
    });

    this.on('teacher.sessions_withdrawn', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      for (const booking of p.bookings) {
        await notify(
          'teacher.classes_withdrawn',
          await this.people.learnerContacts(booking.studentId),
          { teacherName: teacher.name },
          L.booking(booking.bookingId),
        );
      }
    });

    this.on('teacher.rank_changed', async (p, notify) => {
      await notify('teacher.rank_changed', [p.userId], { rank: p.rank }, L.ustadProfile());
    });

    this.on('teacher.change_requested', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'teacher.change_requested.staff',
        await this.people.staff(Permission.TeachersApprove, [p.userId]),
        { teacherName: teacher.name, kind: p.kind },
        L.adminChangeRequest(p.requestId),
      );
    });

    this.on('teacher.change_decided', async (p, notify) => {
      await notify(
        p.approved ? 'teacher.change_approved' : 'teacher.change_rejected',
        [p.userId],
        { kind: p.kind, reason: p.note ?? '' },
        L.ustadProfile(),
      );
    });
  }

  private on<T extends EventType>(
    type: T,
    handler: (payload: EventPayload<T>, notify: Notify, tx: Tx) => Promise<void>,
  ): void {
    this.bus.subscribe(type, `notifications.${type}`, async (payload, tx, context) => {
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
