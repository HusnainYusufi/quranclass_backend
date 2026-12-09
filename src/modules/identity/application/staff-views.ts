import type { RoleWithDetails, UserWithRoles } from '../infrastructure/staff.repository.js';
import { isoDate } from '../identity.contracts.js';
import type {
  AdminUserDetailView,
  AdminUserView,
  RoleView,
  StaffMemberView,
} from '../staff.contracts.js';
import type { ProfileLinks } from './profile-links.js';

export function toStaffMember(user: UserWithRoles): StaffMemberView {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    status: user.status,
    roles: user.roles
      .filter(({ role }) => role.kind === 'STAFF')
      .map(({ role }) => ({ key: role.key, name: role.name, kind: role.kind })),
    hasLogin: user.keycloakId !== null,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toRoleView(role: RoleWithDetails): RoleView {
  return {
    key: role.key,
    name: role.name,
    description: role.description,
    kind: role.kind,
    isSystem: role.isSystem,
    permissions: role.permissions.map((permission) => permission.permissionKey).sort(),
    userCount: role._count.users,
  };
}

export function toAdminUser(user: UserWithRoles): AdminUserView {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    phoneVerified: user.phoneVerifiedAt !== null,
    accountType: user.accountType,
    status: user.status,
    roles: user.roles.map(({ role }) => role.key).sort(),
    onboarded: user.onboardedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toAdminUserDetail(user: UserWithRoles, links: ProfileLinks): AdminUserDetailView {
  return {
    ...toAdminUser(user),
    roleDetails: user.roles
      .map(({ role }) => ({ key: role.key, name: role.name, kind: role.kind }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    hasLogin: user.keycloakId !== null,
    gender: user.gender,
    dateOfBirth: isoDate(user.dateOfBirth),
    country: user.country,
    city: user.city,
    timezone: user.timezone,
    preferredLanguage: user.preferredLanguage,
    onboardedAt: user.onboardedAt?.toISOString() ?? null,
    studentProfileId: links.studentProfileId,
    guardedStudentIds: links.guardedStudentIds,
    studentProfileIds: [
      ...(links.studentProfileId ? [links.studentProfileId] : []),
      ...links.guardedStudentIds,
    ],
    teacherProfileId: links.teacherProfileId,
    statusReason: user.statusReason,
    statusChangedAt: user.statusChangedAt?.toISOString() ?? null,
    guardianConsent: links.guardianConsent,
  };
}
