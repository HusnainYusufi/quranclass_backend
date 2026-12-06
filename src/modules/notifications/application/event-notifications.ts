import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { EventPayload, EventType } from '../../../common/events/event-types.js';
import { EventBus, type EventContext } from '../../../infrastructure/events/event-bus.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { ClassesFacade } from '../../classes/index.js';
import { SupportFacade } from '../../support/index.js';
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
 * Turns domain events into notifications (PRD §19). Each handler runs in the
 * outbox's transaction, once per event; links are portal paths without the
 * language prefix.
 */
@Injectable()
export class EventNotifications implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly writer: NotificationWriter,
    private readonly people: Recipients,
    private readonly classes: ClassesFacade,
    private readonly support: SupportFacade,
  ) {}

  onModuleInit(): void {
    this.on('teacher_application.submitted', async (p, notify) => {
      await notify('teacher_application.received', [p.userId], {}, L.ustadApplication());
      await notify(
        'teacher_application.review_needed',
        await this.people.staff(Permission.TeacherApplicationsReview, [p.userId]),
        {},
        L.adminApplication(p.applicationId),
      );
    });

    this.on('interview.scheduled', async (p, notify) => {
      const data = { scheduledAt: p.scheduledAt };
      await notify(
        'interview.scheduled.applicant',
        [p.applicantUserId],
        data,
        L.ustadApplication(),
      );
      await notify(
        'interview.scheduled.interviewer',
        [p.interviewerId],
        data,
        L.adminApplication(p.applicationId),
      );
    });

    this.on('teacher.approved', async (p, notify) => {
      await notify('teacher.approved', [p.userId], {}, L.ustadProfile());
    });

    this.on('teacher.rate_proposed', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'teacher.rate_proposed.staff',
        await this.people.staff(Permission.TeachersApprove, [p.userId]),
        { teacherName: teacher.name },
        L.adminRateProposals(),
      );
    });

    this.on('teacher.rate_decided', async (p, notify) => {
      await notify(
        p.approved ? 'teacher.rate_approved' : 'teacher.rate_rejected',
        [p.userId],
        { reason: p.note ?? '' },
        L.ustadRates(),
      );
    });

    this.on('teacher.payout_account_changed', async (p, notify) => {
      await notify(
        p.change === 'added' ? 'teacher.payout_account_added' : 'teacher.payout_account_default',
        [p.userId],
        { accountLast4: p.accountLast4 },
        L.ustadEarnings(),
      );
    });

    this.on('booking_request.created', async (p, notify) => {
      const [teacher, studentName] = await Promise.all([
        this.people.teacher(p.teacherId),
        this.people.studentName(p.studentId),
      ]);
      await notify(
        'booking_request.received',
        [teacher.userId],
        { studentName },
        L.ustadRequests(),
      );
      await notify(
        'booking_request.sent',
        [p.requestedById],
        { teacherName: teacher.name },
        L.bookingRequest(p.requestId),
      );
    });

    this.on('booking_request.accepted', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'booking_request.accepted',
        [p.requestedById],
        { teacherName: teacher.name },
        L.booking(p.bookingId),
      );
    });

    this.on('booking_request.declined', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'booking_request.declined',
        [p.requestedById],
        { teacherName: teacher.name, reason: p.reason },
        L.bookingRequest(p.requestId),
      );
    });

    this.on('booking_request.expired', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'booking_request.expired.requester',
        [p.requestedById],
        { teacherName: teacher.name },
        L.bookingRequest(p.requestId),
      );
      await notify(
        'booking_request.expired.ustad',
        [teacher.userId],
        { studentName: '' },
        L.ustadRequests(),
      );
    });

    this.on('booking.confirmed', async (p, notify) => {
      const [teacher, studentName, learnerSide] = await Promise.all([
        this.people.teacher(p.teacherId),
        this.people.studentName(p.studentId),
        this.people.learnerContacts(p.studentId),
      ]);
      await notify(
        'booking.confirmed.learner',
        [p.payerId, ...learnerSide],
        { teacherName: teacher.name },
        L.booking(p.bookingId),
      );
      await notify('booking.confirmed.ustad', [teacher.userId], { studentName }, L.ustadHome());
    });

    this.on('booking.expired', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'booking.expired.payer',
        [p.payerId],
        { teacherName: teacher.name },
        L.booking(p.bookingId),
      );
      await notify('booking.expired.ustad', [teacher.userId], {}, L.ustadHome());
    });

    this.on('booking.cancelled', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify('booking.cancelled', [p.payerId], { reason: p.reason }, L.booking(p.bookingId));
      await notify('booking.cancelled', [teacher.userId], { reason: p.reason }, L.ustadHome());
    });

    this.on('booking.renewal_due', async (p, notify) => {
      await notify('booking.renewal_due', [p.payerId], {}, L.invoice(p.invoiceId));
    });

    this.on('booking.past_due', async (p, notify) => {
      await notify('booking.past_due', [p.payerId], {}, L.booking(p.bookingId));
      const teacher = await this.people.teacher(p.teacherId);
      if (teacher.userId) {
        await notify('booking.past_due.ustad', [teacher.userId], {}, L.ustadHome());
      }
    });

    this.on('invoice.created', async (p, notify) => {
      if (p.totalMinor <= 0) {
        return;
      }
      await notify(
        'invoice.created',
        [p.payerId],
        { totalMinor: p.totalMinor, currency: p.currency, dueAt: p.dueAt },
        L.invoice(p.invoiceId),
      );
    });

    this.on('payment.submitted', async (p, notify) => {
      await notify('payment.submitted.payer', [p.payerId], {}, L.invoice(p.invoiceId));
      await notify(
        'payment.submitted.staff',
        await this.people.staff(Permission.PaymentsVerify, [p.payerId]),
        {},
        L.adminPayment(p.paymentId),
      );
    });

    this.on('payment.verified', async (p, notify) => {
      await notify('payment.verified', [p.payerId], {}, L.invoice(p.invoiceId));
    });

    this.on('payment.rejected', async (p, notify) => {
      await notify('payment.rejected', [p.payerId], { reason: p.reason }, L.invoice(p.invoiceId));
    });

    this.on('refund.paid', async (p, notify) => {
      await notify(
        'refund.paid',
        [p.payerId],
        { amountMinor: p.amountMinor, currency: 'PKR' },
        L.invoice(p.invoiceId),
      );
    });

    this.on('payout.requested', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'payout.requested.staff',
        await this.people.staff(Permission.PayoutsManage, teacher.userId ? [teacher.userId] : []),
        { teacherName: teacher.name, amountMinor: p.amountMinor, currency: 'PKR' },
        L.adminPayouts(),
      );
    });

    this.on('payout.paid', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify(
        'payout.paid',
        [teacher.userId],
        { amountMinor: p.amountMinor, currency: 'PKR' },
        L.ustadEarnings(),
      );
    });

    this.on('payout.rejected', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      await notify('payout.rejected', [teacher.userId], { reason: p.reason }, L.ustadEarnings());
    });

    this.on('session.completed', async (p, notify) => {
      const [teacher, studentName] = await Promise.all([
        this.people.teacher(p.teacherId),
        this.people.studentName(p.studentId),
      ]);
      await notify(
        'session.completed.ustad',
        [teacher.userId],
        { studentName },
        L.classroom(p.sessionId),
      );
    });

    this.on('session.missed', async (p, notify) => {
      const [teacher, learnerSide, session] = await Promise.all([
        this.people.teacher(p.teacherId),
        this.people.learnerContacts(p.studentId),
        this.classes.getSession(p.sessionId),
      ]);
      const data = { status: p.status, startsAt: session?.startsAt.toISOString() ?? null };
      await notify('session.missed.learner', learnerSide, data, L.classroom(p.sessionId));
      await notify('session.missed.ustad', [teacher.userId], data, L.classroom(p.sessionId));
    });

    this.on('session.rescheduled', async (p, notify) => {
      const [teacher, learnerSide] = await Promise.all([
        this.people.teacher(p.teacherId),
        this.people.learnerContacts(p.studentId),
      ]);
      await notify(
        'session.rescheduled',
        [teacher.userId, ...learnerSide],
        { startsAt: p.startsAt },
        L.classroom(p.newSessionId),
      );
    });

    this.on('session.cancelled', async (p, notify) => {
      const [teacher, learnerSide, session] = await Promise.all([
        this.people.teacher(p.teacherId),
        this.people.learnerContacts(p.studentId),
        this.classes.getSession(p.sessionId),
      ]);
      await notify(
        'session.cancelled',
        [teacher.userId, ...learnerSide],
        { startsAt: session?.startsAt.toISOString() ?? null, reason: p.reason },
        L.classroom(p.sessionId),
      );
    });

    this.on('reschedule.requested', async (p, notify) => {
      const teacher = await this.people.teacher(p.teacherId);
      const byUstad = p.requestedById === teacher.userId;
      const others = byUstad ? await this.people.learnerContacts(p.studentId) : [teacher.userId];
      await notify(
        'reschedule.requested',
        others.filter((id) => id !== p.requestedById),
        {},
        byUstad ? L.learnerClass(p.sessionId) : L.classroom(p.sessionId),
      );
    });

    this.on('cancellation.requested', async (p, notify) => {
      await notify(
        'cancellation.requested.staff',
        await this.people.staff(Permission.BookingsManage, [p.requestedById]),
        {},
        L.adminCancellation(p.cancellationId),
      );
      await notify(
        'cancellation.requested.requester',
        [p.requestedById],
        {},
        L.booking(p.bookingId),
      );
    });

    this.on('cancellation.decided', async (p, notify) => {
      await notify(
        p.approved ? 'cancellation.approved' : 'cancellation.rejected',
        [p.requestedById],
        { refundMinor: p.refundMinor, currency: 'PKR' },
        L.booking(p.bookingId),
      );
    });

    this.on('assessment.submitted', async (p, notify) => {
      const [teacher, studentName, learnerSide] = await Promise.all([
        this.people.teacher(p.teacherId),
        this.people.studentName(p.studentId),
        this.people.learnerContacts(p.studentId),
      ]);
      await notify(
        'assessment.submitted',
        learnerSide,
        { teacherName: teacher.name, studentName },
        L.classroom(p.sessionId),
      );
    });

    this.on('certificate.issued', async (p, notify) => {
      const [studentName, learnerSide] = await Promise.all([
        this.people.studentName(p.studentId),
        this.people.learnerContacts(p.studentId),
      ]);
      await notify(
        'certificate.issued',
        learnerSide,
        { studentName },
        L.certificate(p.certificateId),
      );
    });

    this.on('ticket.created', async (p, notify, tx) => {
      const ticket = await this.support.findTicketSummary(p.ticketId, tx);
      if (!ticket) {
        return;
      }
      const data = {
        ticketNumber: ticket.number,
        subject: ticket.subject,
        category: ticket.category,
      };
      // Child-safety reports go only to safeguarding staff (PRD §22).
      const permission =
        ticket.category === 'CHILD_SAFETY'
          ? Permission.SupportSafeguarding
          : Permission.SupportHandle;
      await notify(
        'ticket.created.staff',
        await this.people.staff(permission, [p.requesterId]),
        data,
        L.adminSupportTicket(p.ticketId),
      );
      await notify('ticket.created.requester', [p.requesterId], data, L.supportTicket(p.ticketId));
    });

    this.on('ticket.replied', async (p, notify, tx) => {
      const ticket = await this.support.findTicketSummary(p.ticketId, tx);
      if (!ticket) {
        return;
      }
      const data = { ticketNumber: ticket.number, subject: ticket.subject };
      if (p.byStaff) {
        await notify(
          'ticket.replied.requester',
          [p.requesterId],
          data,
          L.supportTicket(p.ticketId),
        );
        return;
      }
      const permission =
        ticket.category === 'CHILD_SAFETY'
          ? Permission.SupportSafeguarding
          : Permission.SupportHandle;
      const staff = ticket.assigneeId
        ? [ticket.assigneeId]
        : await this.people.staff(permission, [p.requesterId]);
      await notify('ticket.replied.staff', staff, data, L.adminSupportTicket(p.ticketId));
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
