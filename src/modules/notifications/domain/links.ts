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
  ustadHome: () => '/app/ustad',
  ustadProfile: () => '/app/ustad/profile',
  /** Rate proposals are made and tracked from the profile page. */
  ustadRates: () => '/app/ustad/profile',
  /** Planned: incoming booking requests in the Ustad workspace. */
  ustadRequests: () => '/app/ustad/requests',
  /** Planned: earnings and withdrawals in the Ustad workspace. */
  ustadEarnings: () => '/app/ustad/earnings',

  // ── Learners, parents and payers ─────────────────────────────────────────
  /** Planned: a booking request seen by whoever sent it. */
  bookingRequest: (requestId: string) => `/app/bookings/requests/${requestId}`,
  /** Planned: a booking seen by its payer or learner. */
  booking: (bookingId: string) => `/app/bookings/${bookingId}`,
  /** Planned: an invoice with payment instructions and proof upload. */
  invoice: (invoiceId: string) => `/app/invoices/${invoiceId}`,
  /** Planned: the learner's class history entry (reschedule requests live here). */
  learnerClass: (sessionId: string) => `/app/classes/${sessionId}`,
  /** Planned: the learner's certificates. */
  certificate: (certificateId: string) => `/app/certificates/${certificateId}`,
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
  adminInterviews: () => '/admin/interviews',
  /** Rate proposals are decided next to the Ustad list. */
  adminRateProposals: () => '/admin/ustads',
  /** Planned: a payment in the verification queue. */
  adminPayment: (paymentId: string) => `/admin/payments/${paymentId}`,
  /** Planned: the withdrawal and payout queue. */
  adminPayouts: () => '/admin/payouts',
  /** Planned: a cancellation request under bookings. */
  adminCancellation: (cancellationId: string) => `/admin/bookings/cancellations/${cancellationId}`,
  /** Planned: a ticket in the support desk. */
  adminSupportTicket: (ticketId: string) => `/admin/support/${ticketId}`,
} as const;
