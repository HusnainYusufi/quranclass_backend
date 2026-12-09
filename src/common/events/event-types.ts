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
    /** Added with in-platform rooms; absent on events written before. */
    durationMinutes?: number;
    mode?: 'IN_PLATFORM' | 'EXTERNAL_LINK' | 'IN_PERSON';
    meetingUrl?: string | null;
    location?: string | null;
  };
  /** Staff cancelled an interview, or the applicant missed it (`noShow`). */
  'interview.cancelled': {
    interviewId: string;
    applicationId: string;
    applicantUserId: string;
    interviewerId: string;
    scheduledAt: string;
    reason: string;
    noShow: boolean;
    /** Cancelled because the application was rejected: the applicant gets the rejection instead. */
    byRejection: boolean;
  };
  /** Staff asked the applicant for more documents (application back in their hands). */
  'teacher_application.documents_requested': {
    applicationId: string;
    userId: string;
    note: string;
  };
  'teacher_application.rejected': {
    applicationId: string;
    userId: string;
    reason: string;
    /** First moment a new application is accepted. */
    reapplyAvailableFrom: string;
  };
  'teacher.approved': { teacherId: string; userId: string };
  /**
   * Suspended, reinstated or deactivated (PRD §6, §20). SUSPENDED and
   * DEACTIVATED take effect at once: classes and booking requests are withdrawn.
   */
  'teacher.status_changed': {
    teacherId: string;
    userId: string;
    from: string;
    to: 'ACTIVE' | 'PENDING_AGREEMENT' | 'SUSPENDED' | 'DEACTIVATED';
    reason: string | null;
    /** Emergency safeguarding suspension (child safety). */
    safeguarding: boolean;
    actorId: string;
  };
  /**
   * The suspended or deactivated Ustad's future classes were cancelled and live
   * rooms closed; families are told once, staff follow up on the ticket.
   */
  'teacher.sessions_withdrawn': {
    teacherId: string;
    /** One entry per affected booking. */
    bookings: { bookingId: string; studentId: string }[];
    cancelledCount: number;
    ticketId: string | null;
  };
  /** Staff changed an approved Ustad's internal rank (quality review or correction). */
  'teacher.rank_changed': {
    teacherId: string;
    userId: string;
    rank: string;
    source: 'QUALITY_REVIEW' | 'ADMIN_OVERRIDE';
  };
  /** An approved Ustad asked to change profile, qualification, media or identity data. */
  'teacher.change_requested': {
    requestId: string;
    teacherId: string;
    userId: string;
    kind: string;
  };
  'teacher.change_decided': {
    requestId: string;
    teacherId: string;
    userId: string;
    kind: string;
    approved: boolean;
    note: string | null;
  };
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
  /**
   * Monthly renewal cannot continue (PRD §20, no silent termination): the
   * booking ends after its paid classes. `reason` is a kebab-case code.
   */
  'booking.renewal_stopped': {
    bookingId: string;
    payerId: string;
    teacherId: string;
    studentId: string;
    reason: string;
    /** When the last booked class starts, if any are left. */
    lastClassAt: string | null;
  };
  /** One party proposed new weekly class times for a recurring booking. */
  'booking.schedule_change_requested': {
    changeId: string;
    bookingId: string;
    requestedById: string;
    payerId: string;
    teacherId: string;
    studentId: string;
  };
  /** The other party accepted (classes moved) or declined a schedule change. */
  'booking.schedule_change_decided': {
    changeId: string;
    bookingId: string;
    requestedById: string;
    payerId: string;
    teacherId: string;
    studentId: string;
    accepted: boolean;
    movedCount: number;
    /** First class at the new times, when accepted. */
    firstStartsAt: string | null;
    reason: string | null;
  };
  /** A learner (or guardian) marked days off; booked classes inside are listed. */
  'learner.time_off_added': {
    timeOffId: string;
    studentId: string;
    createdById: string;
    startsOn: string;
    endsOn: string;
    conflictingSessionIds: string[];
  };
  /**
   * New Ustad time off or a platform holiday overlaps classes already booked
   * with this Ustad: both sides are asked to move them.
   */
  'availability.sessions_conflict': {
    teacherId: string;
    source: 'TIME_OFF' | 'HOLIDAY';
    sessionIds: string[];
  };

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
  'payout.approved': { payoutId: string; teacherId: string; amountMinor: number };
  /** Money was verified for a booking period that had already been released or cancelled. */
  'payment.paid_after_release': {
    invoiceId: string;
    invoiceNumber: string;
    bookingId: string;
    periodId: string;
    payerId: string;
    amountMinor: number;
  };
  /** A payment has waited longer than the verification SLA, or its first class is near. */
  'payment.verification_overdue': {
    paymentId: string;
    invoiceId: string;
    invoiceNumber: string;
    amountMinor: number;
    payerId: string;
    firstClassAt: string | null;
  };
  /** Class credit was added to a payer's balance. */
  'credit.issued': {
    creditEntryId: string;
    payerId: string;
    amountMinor: number;
    kind: string;
    invoiceId: string | null;
  };
  'adjustment.requested': {
    adjustmentId: string;
    kind: string;
    amountMinor: number;
    requestedById: string;
  };
  'adjustment.decided': {
    adjustmentId: string;
    kind: string;
    approved: boolean;
    teacherId: string | null;
    payerId: string | null;
    amountMinor: number;
    requestedById: string;
  };
  'payment.dispute_opened': {
    disputeId: string;
    invoiceId: string;
    invoiceNumber: string;
    payerId: string;
  };
  'payment.dispute_resolved': {
    disputeId: string;
    invoiceId: string;
    invoiceNumber: string;
    payerId: string;
    resolution: string;
  };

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
  /**
   * A class is waiting on someone (PRD §12): `party` nudges the absent side
   * that the other is waiting; `staff` reports an Ustad who has not arrived.
   */
  'session.party_late': {
    sessionId: string;
    teacherId: string;
    studentId: string;
    absent: 'USTAD' | 'STUDENT';
    audience: 'party' | 'staff';
    minutesLate: number;
  };
  /** A participant disputed a class outcome; staff review it (UNDER_REVIEW). */
  'session.disputed': {
    sessionId: string;
    bookingId: string;
    teacherId: string;
    studentId: string;
    disputedById: string;
    previousStatus: string;
    ticketId: string;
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
    /** Staff decided the learner gets the class's paid share back as class credit. */
    creditLearner?: boolean;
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
  /** A Hifz completion exam was scheduled (PRD §15). */
  'hifz_exam.scheduled': {
    examId: string;
    studentId: string;
    examinerId: string;
    scheduledFor: string;
  };
  'hifz_exam.decided': { examId: string; studentId: string; passed: boolean };
  /** An Ustad or supervisor recorded the learner's entry stage and level (PRD §13). */
  'placement.recorded': {
    placementId: string;
    studentId: string;
    specialization: string;
    level: string;
  };

  'ticket.created': { ticketId: string; requesterId: string; category: string };
  'ticket.replied': { ticketId: string; requesterId: string; byStaff: boolean };
  /** A visitor sent the public Contact form; staff are told, the visitor gets a receipt. */
  'contact.received': { messageId: string; topic: string };

  /**
   * A minor's guardian must confirm the account: a link goes to the named
   * guardian by email and SMS (PRD §5, §28). Also published when the link is resent.
   */
  'student.guardian_consent_requested': {
    requestId: string;
    studentId: string;
    studentUserId: string;
  };
  /** The guardian confirmed (their account is now linked) or declined. */
  'student.guardian_consent_decided': {
    requestId: string;
    studentId: string;
    studentUserId: string;
    /** The confirming guardian's user; null for a decline from the emailed link. */
    guardianUserId: string | null;
    granted: boolean;
  };
  /**
   * The malware scanner found a threat in an upload (PRD §28). The object is
   * deleted; the uploader is asked to upload a clean copy and security staff
   * are alerted.
   */
  'file.infected': {
    fileId: string;
    purpose: string;
    /** The name the uploader gave the file, shown back to them. */
    fileName: string | null;
    uploadedById: string | null;
    signature: string;
  };
  /**
   * A security alert rule matched (repeated failed logins, phone-code
   * guessing, access refusals, duplicate CNIC, infected upload, broken audit
   * chain). Staff holding audit.read are notified.
   */
  'security.alert': {
    /** Rule key, for example "login-failures" or "audit-chain". */
    rule: string;
    /** The account concerned, when there is one. */
    subjectUserId: string | null;
    count: number;
    windowMinutes: number;
    /** The `alert.raised` security event, for the staff deep link. */
    securityEventId: string;
  };
  /** Suspended, reactivated or deactivated by staff, or closed by the user. */
  'account.status_changed': {
    userId: string;
    status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
    previous: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
    byStaff: boolean;
    /** Staff member or account holder who made the change. */
    actorId: string;
  };
}

export type EventType = keyof DomainEvents;
export type EventPayload<T extends EventType> = DomainEvents[T];
