/**
 * System role keys. Roles and their permissions live in the database (PRD §3,
 * §26); these keys name the seeded system roles. Super admins may add custom
 * staff roles, so an actor's roles are plain strings.
 */
export const Role = {
  Student: 'student',
  Parent: 'parent',
  Ustad: 'ustad',
  Moderator: 'moderator',
  FinanceManager: 'finance_manager',
  TeacherInterviewer: 'teacher_interviewer',
  SupportAgent: 'support_agent',
  AcademicSupervisor: 'academic_supervisor',
  ContentManager: 'content_manager',
  SuperAdmin: 'super_admin',
} as const;

export type Role = (typeof Role)[keyof typeof Role];

/** Roles customers hold. Granted by workflows, never by a staff member's choice. */
export const CUSTOMER_ROLES: ReadonlySet<string> = new Set([Role.Student, Role.Parent, Role.Ustad]);
