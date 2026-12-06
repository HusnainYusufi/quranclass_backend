import { Permission } from '../../../common/auth/permissions.js';
import { Role } from '../../../common/auth/role.js';
import { RoleKind } from '../../../generated/prisma/enums.js';

export interface SystemRoleDefinition {
  readonly key: Role;
  readonly name: string;
  readonly description: string;
  readonly kind: RoleKind;
  /** Granted when the role is first created. Super admins may change them later. */
  readonly defaultPermissions: readonly Permission[];
}

/**
 * Roles from PRD §3. `super_admin` holds every permission implicitly, so new
 * permissions apply to it without a data change.
 */
export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    key: Role.Student,
    name: 'Student',
    description: 'Learner',
    kind: RoleKind.CUSTOMER,
    defaultPermissions: [],
  },
  {
    key: Role.Parent,
    name: 'Parent',
    description: 'Parent or guardian of learners',
    kind: RoleKind.CUSTOMER,
    defaultPermissions: [],
  },
  {
    key: Role.Ustad,
    name: 'Ustad',
    description: 'Approved teacher',
    kind: RoleKind.CUSTOMER,
    defaultPermissions: [],
  },
  {
    key: Role.Moderator,
    name: 'Moderator',
    description: 'Observes classes for quality and safety',
    kind: RoleKind.STAFF,
    defaultPermissions: [Permission.ClassesMonitor, Permission.ClassesTerminate],
  },
  {
    key: Role.FinanceManager,
    name: 'Finance Manager',
    description: 'Verifies payments; manages refunds and payouts',
    kind: RoleKind.STAFF,
    defaultPermissions: [
      Permission.PaymentsVerify,
      Permission.RefundsManage,
      Permission.PayoutsManage,
      Permission.LedgerRead,
      Permission.CouponsManage,
      Permission.ReportsRead,
    ],
  },
  {
    key: Role.TeacherInterviewer,
    name: 'Teacher Interviewer',
    description: 'Reviews applications and interviews Ustads',
    kind: RoleKind.STAFF,
    defaultPermissions: [
      Permission.TeacherApplicationsReview,
      Permission.InterviewsManage,
      Permission.TeacherDocumentsRead,
    ],
  },
  {
    key: Role.SupportAgent,
    name: 'Customer Support Agent',
    description: 'Handles tickets and booking issues',
    kind: RoleKind.STAFF,
    defaultPermissions: [
      Permission.SupportHandle,
      Permission.StudentsRead,
      Permission.BookingsManage,
    ],
  },
  {
    key: Role.AcademicSupervisor,
    name: 'Academic Supervisor',
    description: 'Curriculum, assessments and certificates',
    kind: RoleKind.STAFF,
    defaultPermissions: [
      Permission.CurriculumManage,
      Permission.AssessmentsReview,
      Permission.CertificatesApprove,
      Permission.StudentsRead,
    ],
  },
  {
    key: Role.ContentManager,
    name: 'Content Manager',
    description: 'Website content and SEO',
    kind: RoleKind.STAFF,
    defaultPermissions: [Permission.CmsManage, Permission.ReviewsModerate],
  },
  {
    key: Role.SuperAdmin,
    name: 'Super Admin',
    description: 'Every permission',
    kind: RoleKind.STAFF,
    defaultPermissions: [],
  },
];
