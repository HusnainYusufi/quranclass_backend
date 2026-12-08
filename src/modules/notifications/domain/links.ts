/**
 * Portal deep links carried by notifications (in-app and email buttons).
 * Paths have no language prefix: the portal's middleware adds it. Every link
 * lives here, so a portal route change is a one-line edit.
 *
 * Routes marked "planned" were not built in the portal when this map was
 * written; check them against the portal before launch.
 */
export const PortalLinks = {
  // ── Ustad application and workspace ──────────────────────────────────────
  ustadApplication: () => '/app/application',
  /** The in-platform interview room, for the applicant, the interviewer and approving staff. */
  interviewRoom: (interviewId: string) => `/app/interviews/${interviewId}`,
  ustadHome: () => '/app/ustad',
  ustadProfile: () => '/app/ustad/profile',
  /** Rate proposals are made and tracked from the profile page. */
  ustadRates: () => '/app/ustad/profile',
  /** A booking seen by its Ustad: agreement, classes, schedule changes, cancellation. */
  ustadBooking: (bookingId: string) => `/app/ustad/bookings/${bookingId}`,
  /** The Ustad's calendar of classes (day, week, month). */
  ustadSchedule: () => '/app/ustad/schedule',
  /** Weekly availability, time off and classes that clash with time off. */
  ustadAvailability: () => '/app/ustad/availability',
  /** Planned: incoming booking requests in the Ustad workspace. */
  ustadRequests: () => '/app/ustad/requests',
  /** Planned: earnings and withdrawals in the Ustad workspace. */
  ustadEarnings: () => '/app/ustad/earnings',

  // ── Learners, parents and payers ─────────────────────────────────────────
  /** Planned: a booking request seen by whoever sent it. */
  bookingRequest: (requestId: string) => `/app/bookings/requests/${requestId}`,
  /** Planned: a booking seen by its payer or learner. */
  booking: (bookingId: string) => `/app/bookings/${bookingId}`,
  /** A learner's days off (travel, exams) and the classes inside them. */
  learnerTimeOff: () => '/app/time-off',
  /** Planned: an invoice with payment instructions and proof upload. */
  invoice: (invoiceId: string) => `/app/invoices/${invoiceId}`,
  /** The payer's class credit balance and history. */
  credits: () => '/app/invoices/credits',
  /** Planned: the learner's class history entry (reschedule requests live here). */
  learnerClass: (sessionId: string) => `/app/classes/${sessionId}`,
  /** Planned: the learner's certificates. */
  certificate: (certificateId: string) => `/app/certificates/${certificateId}`,
  /** The learner's progress: memorisation, revision, Hifz exams and milestones. */
  learnerProgress: () => '/app/progress',
  learnerHome: () => '/app/student',
  parentHome: () => '/app/parent',
  /** Account settings: profile, guardian, consents, security and closure. */
  settings: () => '/app/settings',
  /** Guardian requests waiting for the signed-in person, at the top of Settings. */
  guardianRequests: () => '/app/settings#guardian-requests',
  /** The public contact form, for people who cannot sign in. */
  contact: () => '/contact',
  /** Planned: a support ticket seen by its requester. */
  supportTicket: (ticketId: string) => `/app/support/${ticketId}`,

  // ── Both sides of a class ────────────────────────────────────────────────
  /**
   * Planned: the live classroom. It also explains closed states (too early,
   * finished, cancelled), so it suits every per-class notice.
   */
  classroom: (sessionId: string) => `/classroom/${sessionId}`,

  // ── Staff ────────────────────────────────────────────────────────────────
  adminApplication: (applicationId: string) => `/admin/applications/${applicationId}`,
  /** Security events and alerts, under the audit section. */
  adminSecurityLog: () => '/admin/audit/security',
  /** A class in the sessions explorer: attendance, review and resolution. */
  adminClassSession: (sessionId: string) => `/admin/monitoring/sessions/${sessionId}`,
  /** The live board, to observe a class that is waiting or live. */
  adminLiveBoard: () => '/admin/monitoring',
  adminInterviews: () => '/admin/interviews',
  /** Rate proposals have their own queue next to the Ustad list. */
  adminRateProposals: () => '/admin/ustads/rate-proposals',
  adminTeacher: (teacherId: string) => `/admin/ustads/${teacherId}`,
  /** A profile, qualification, media or identity change waiting for approval. */
  adminChangeRequest: (requestId: string) => `/admin/ustads/changes/${requestId}`,
  /** Planned: a payment in the verification queue. */
  adminPayment: (paymentId: string) => `/admin/payments/${paymentId}`,
  /** Planned: the withdrawal and payout queue. */
  adminPayouts: () => '/admin/payouts',
  /** Ledger adjustments waiting for a second approval. */
  adminAdjustments: () => '/admin/payouts/adjustments',
  /** Payment disputes: open and resolved. */
  adminDisputes: () => '/admin/payments/disputes',
  /** Money paid for a booking already released or cancelled, waiting to be refunded or credited. */
  adminUnapplied: () => '/admin/payments/unapplied',
  /** Planned: a cancellation request under bookings. */
  adminCancellation: (cancellationId: string) => `/admin/bookings/cancellations/${cancellationId}`,
  /** Planned: a ticket in the support desk. */
  adminSupportTicket: (ticketId: string) => `/admin/support/${ticketId}`,
  adminContactMessage: (messageId: string) => `/admin/support/contact/${messageId}`,
  /** The Hifz exam desk: scheduling, results and linked certificates. */
  adminHifzExam: (examId: string) => `/admin/curriculum/hifz-exams/${examId}`,
} as const;
