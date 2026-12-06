/**
 * Domain events and their payloads (ARCHITECTURE §4.4). Emitters write them
 * through `EventBus.publish` inside their transaction; handlers in other
 * modules subscribe by name. Payloads carry IDs and the few facts handlers
 * need; handlers load anything else through facades.
 */
export interface DomainEvents {
  'teacher_application.submitted': { applicationId: string; teacherId: string; userId: string };
  'interview.scheduled': {
    interviewId: string;
    applicationId: string;
    applicantUserId: string;
    interviewerId: string;
    scheduledAt: string;
  };
  'teacher.approved': { teacherId: string; userId: string };
  /** An active Ustad proposed new rates; staff with teachers.approve decide. */
  'teacher.rate_proposed': { proposalId: string; teacherId: string; userId: string };
  /** A payout account was added or made default; the Ustad is told, in case it was not them. */
  'teacher.payout_account_changed': {
    teacherId: string;
    userId: string;
    accountLast4: string;
    change: 'added' | 'made_default';
  };
  /** Staff approved (rates now in force for new bookings) or rejected a proposal. */
  'teacher.rate_decided': {
    proposalId: string;
    teacherId: string;
    userId: string;
    approved: boolean;
    hourlyRateMinor: number | null;
    monthlyRateMinor: number | null;
    currency: string;
    /** The approval note, or the rejection reason. */
    note: string | null;
  };

  'booking_request.created': {
    requestId: string;
    teacherId: string;
    studentId: string;
    requestedById: string;
  };
  'booking_request.accepted': {
    requestId: string;
    bookingId: string;
    invoiceId: string;
    requestedById: string;
    teacherId: string;
  };
  'booking_request.declined': {
    requestId: string;
    requestedById: string;
    teacherId: string;
    reason: string;
  };
  'booking_request.expired': { requestId: string; requestedById: string; teacherId: string };
  'booking.confirmed': { bookingId: string; payerId: string; teacherId: string; studentId: string };
  'booking.expired': { bookingId: string; payerId: string; teacherId: string };
  'booking.cancelled': {
    bookingId: string;
    payerId: string;
    teacherId: string;
    reason: string;
  };
  'booking.renewal_due': {
    bookingId: string;
    periodId: string;
    invoiceId: string;
    payerId: string;
  };
  /** A renewal was not paid before its first class: its sessions were released. */
  'booking.past_due': { bookingId: string; periodId: string; payerId: string; teacherId: string };

  'invoice.created': {
    invoiceId: string;
    payerId: string;
    totalMinor: number;
    currency: string;
    dueAt: string;
    bookingId: string | null;
    periodId: string | null;
  };
  'payment.submitted': { paymentId: string; invoiceId: string; payerId: string };
  'payment.verified': {
    paymentId: string;
    invoiceId: string;
    payerId: string;
    bookingId: string | null;
    periodId: string | null;
  };
  /**
   * An invoice is fully paid: after verification, or at once when its total is
   * zero (free trial). Booking confirms on this, not on payment.verified.
   */
  'invoice.paid': {
    invoiceId: string;
    payerId: string;
    bookingId: string | null;
    periodId: string | null;
    paymentId: string | null;
  };
  'payment.rejected': { paymentId: string; invoiceId: string; payerId: string; reason: string };
  'refund.paid': { refundId: string; invoiceId: string; payerId: string; amountMinor: number };
  'payout.requested': { payoutId: string; teacherId: string; amountMinor: number };
  'payout.paid': { payoutId: string; teacherId: string; amountMinor: number };
  'payout.rejected': { payoutId: string; teacherId: string; reason: string };

  'session.completed': {
    sessionId: string;
    bookingId: string;
    periodId: string | null;
    teacherId: string;
    studentId: string;
  };
  /** STUDENT_NO_SHOW, USTAD_NO_SHOW, BOTH_ABSENT or INTERRUPTED. */
  'session.missed': {
    sessionId: string;
    bookingId: string;
    teacherId: string;
    studentId: string;
    status: string;
  };
  'session.rescheduled': {
    sessionId: string;
    newSessionId: string;
    bookingId: string;
    teacherId: string;
    studentId: string;
    startsAt: string;
  };
  'session.cancelled': {
    sessionId: string;
    bookingId: string;
    teacherId: string;
    studentId: string;
    reason: string;
  };
  'reschedule.requested': {
    requestId: string;
    sessionId: string;
    requestedById: string;
    teacherId: string;
    studentId: string;
  };

  'cancellation.requested': { cancellationId: string; bookingId: string; requestedById: string };
  'cancellation.decided': {
    cancellationId: string;
    bookingId: string;
    approved: boolean;
    refundMinor: number;
    requestedById: string;
  };

  'assessment.submitted': {
    assessmentId: string;
    sessionId: string;
    studentId: string;
    teacherId: string;
  };
  /** Drives the session read model in classes; status only moves forward. */
  'assessment.status_changed': {
    assessmentId: string;
    sessionId: string;
    status: 'DRAFT' | 'SUBMITTED' | 'REVIEWED';
  };
  'certificate.issued': { certificateId: string; studentId: string };

  'ticket.created': { ticketId: string; requesterId: string; category: string };
  'ticket.replied': { ticketId: string; requesterId: string; byStaff: boolean };
}

export type EventType = keyof DomainEvents;
export type EventPayload<T extends EventType> = DomainEvents[T];
