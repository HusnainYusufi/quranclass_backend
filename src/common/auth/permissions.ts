/**
 * The permission catalogue. Code checks these keys, so they are defined here;
 * which role holds which permission is data, edited by super admins
 * (docs/ARCHITECTURE.md, section 2.2). Rows are synced to the `permissions`
 * table at start-up.
 */
export const Permission = {
  TeacherApplicationsReview: 'teacher_applications.review',
  InterviewsManage: 'interviews.manage',
  TeachersApprove: 'teachers.approve',
  TeachersManage: 'teachers.manage',
  TeacherDocumentsRead: 'teacher_documents.read',
  StudentsRead: 'students.read',
  StudentsManage: 'students.manage',
  BookingsManage: 'bookings.manage',
  CatalogManage: 'catalog.manage',
  CouponsManage: 'coupons.manage',
  PaymentsVerify: 'payments.verify',
  RefundsManage: 'refunds.manage',
  PayoutsManage: 'payouts.manage',
  LedgerRead: 'ledger.read',
  ClassesMonitor: 'classes.monitor',
  ClassesTerminate: 'classes.terminate',
  CurriculumManage: 'curriculum.manage',
  AssessmentsReview: 'assessments.review',
  CertificatesApprove: 'certificates.approve',
  SupportHandle: 'support.handle',
  SupportSafeguarding: 'support.safeguarding',
  CmsManage: 'cms.manage',
  ReviewsModerate: 'reviews.moderate',
  StaffManage: 'staff.manage',
  SettingsManage: 'settings.manage',
  AuditRead: 'audit.read',
  ReportsRead: 'reports.read',
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

export const PERMISSION_DESCRIPTIONS: Readonly<Record<Permission, string>> = {
  'teacher_applications.review': 'Review Ustad applications, documents and verification checks',
  'interviews.manage': 'Schedule, cancel and conduct Ustad interviews',
  'teachers.approve': 'Approve Ustads with rank and rates',
  'teachers.manage': 'Suspend, reinstate and deactivate Ustads; decide rate changes',
  'teacher_documents.read': 'Open identity and qualification documents',
  'students.read': 'View student and parent records',
  'students.manage':
    'Correct, suspend, reactivate and deactivate student, parent and child accounts',
  'bookings.manage': 'Manage bookings and agreements; decide cancellations',
  'catalog.manage': 'Manage packages, holidays, commission rules and payment accounts',
  'coupons.manage': 'Create and disable coupons',
  'payments.verify': 'Verify or reject payments',
  'refunds.manage': 'Decide refunds and adjustments',
  'payouts.manage': 'Approve withdrawals and record payouts',
  'ledger.read': 'View the ledger and reconciliation',
  'classes.monitor': 'Observe live classes (listen-only, audited)',
  'classes.terminate': 'End a live class in an emergency',
  'curriculum.manage': 'Manage curricula, lessons and Quran content',
  'assessments.review': 'Review assessments and private supervisor notes',
  'certificates.approve': 'Approve certificates',
  'support.handle': 'Handle support tickets',
  'support.safeguarding': 'Handle child-safety tickets',
  'cms.manage': 'Manage website pages, blogs, FAQs and SEO',
  'reviews.moderate': 'Hide or restore reviews',
  'staff.manage': 'Invite staff and configure roles and permissions',
  'settings.manage': 'Change system settings and feature flags',
  'audit.read': 'Read audit logs',
  'reports.read': 'Read reports',
};

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);

const PERMISSION_KEYS: ReadonlySet<string> = new Set(ALL_PERMISSIONS);

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && PERMISSION_KEYS.has(value);
}
