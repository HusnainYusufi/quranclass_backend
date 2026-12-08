import { z } from 'zod';
import { Gender, PreferredLanguage } from '../../generated/prisma/enums.js';
import { isPermission, type Permission } from '../../common/auth/permissions.js';
import { pageQuerySchema } from '../../common/http/pagination.js';

const roleKey = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{2,40}$/, 'Use 3–41 lower-case letters, digits or underscores.');

const permissionKey = z
  .string()
  .refine((value): value is Permission => isPermission(value), 'Unknown permission.');

const permissionList = z
  .array(permissionKey)
  .max(100)
  .transform((keys) => [...new Set(keys)] as Permission[]);

const roleRef = z.object({
  key: z.string(),
  name: z.string(),
  kind: z.enum(['CUSTOMER', 'STAFF']),
});

export const staffMemberSchema = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  fullName: z.string(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']),
  roles: z.array(roleRef),
  /** True once linked to a Keycloak login. */
  hasLogin: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type StaffMemberView = z.infer<typeof staffMemberSchema>;

export const staffPageSchema = z.object({
  items: z.array(staffMemberSchema),
  nextCursor: z.uuid().nullable(),
});

export const staffQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().min(2).max(100).optional(),
  /** Only staff holding this permission (super admins hold every permission). */
  permission: permissionKey.optional(),
});
export type StaffQuery = z.infer<typeof staffQuerySchema>;

/** A staff member as shown in pickers, for example when assigning an interviewer. */
export const staffDirectoryEntrySchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.string().nullable(),
});
export type StaffDirectoryEntry = z.infer<typeof staffDirectoryEntrySchema>;

export const staffDirectoryPageSchema = z.object({
  items: z.array(staffDirectoryEntrySchema),
  nextCursor: z.uuid().nullable(),
});

export const inviteStaffSchema = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  fullName: z.string().trim().min(2).max(120),
  roles: z.array(roleKey).min(1).max(10),
});
export type InviteStaffBody = z.infer<typeof inviteStaffSchema>;

export const inviteResultSchema = staffMemberSchema.extend({
  /** False when the account exists but Keycloak could not send the setup email; resend it. */
  setupEmailSent: z.boolean(),
});
export type InviteResultView = z.infer<typeof inviteResultSchema>;

export const setStaffRolesSchema = z.strictObject({
  roles: z.array(roleKey).max(10),
});
export type SetStaffRolesBody = z.infer<typeof setStaffRolesSchema>;

export const staffStatusSchema = z.strictObject({
  reason: z.string().trim().min(3).max(500),
});
export type StaffStatusBody = z.infer<typeof staffStatusSchema>;

export const roleViewSchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: z.enum(['CUSTOMER', 'STAFF']),
  isSystem: z.boolean(),
  /** super_admin holds every permission implicitly and lists none. */
  permissions: z.array(z.string()),
  userCount: z.number().int(),
});
export type RoleView = z.infer<typeof roleViewSchema>;

export const createRoleSchema = z.strictObject({
  key: roleKey,
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  permissions: permissionList,
});
export type CreateRoleBody = z.infer<typeof createRoleSchema>;

export const setRolePermissionsSchema = z.strictObject({ permissions: permissionList });
export type SetRolePermissionsBody = z.infer<typeof setRolePermissionsSchema>;

export const permissionViewSchema = z.object({ key: z.string(), description: z.string() });

export const adminUserSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  phoneVerified: z.boolean(),
  accountType: z.enum(['STUDENT', 'PARENT', 'USTAD_APPLICANT', 'CHILD', 'STAFF']).nullable(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']),
  roles: z.array(z.string()),
  onboarded: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type AdminUserView = z.infer<typeof adminUserSchema>;

/** One person, with contact details and the profiles linked to them. */
export const adminUserDetailSchema = adminUserSchema.extend({
  roleDetails: z.array(
    z.object({ key: z.string(), name: z.string(), kind: z.enum(['CUSTOMER', 'STAFF']) }),
  ),
  hasLogin: z.boolean(),
  gender: z.enum(Gender).nullable(),
  dateOfBirth: z.iso.date().nullable(),
  country: z.string().nullable(),
  city: z.string().nullable(),
  timezone: z.string(),
  preferredLanguage: z.enum(PreferredLanguage),
  onboardedAt: z.iso.datetime().nullable(),
  /** The user's own learner profile. */
  studentProfileId: z.uuid().nullable(),
  /** Learner profiles the user guards (a parent's children). */
  guardedStudentIds: z.array(z.uuid()),
  /** Every linked learner profile: own first, then guarded. */
  studentProfileIds: z.array(z.uuid()),
  teacherProfileId: z.uuid().nullable(),
  /** Why the account is suspended or deactivated; null while active. */
  statusReason: z.string().nullable(),
  statusChangedAt: z.iso.datetime().nullable(),
  /** For a learner minor: whether their guardian confirmed. */
  guardianConsent: z.enum(['NOT_REQUIRED', 'PENDING', 'GRANTED', 'DECLINED']).nullable(),
});
export type AdminUserDetailView = z.infer<typeof adminUserDetailSchema>;

export const adminUserPageSchema = z.object({
  items: z.array(adminUserSchema),
  nextCursor: z.uuid().nullable(),
});

export const userQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().min(2).max(100).optional(),
  accountType: z.enum(['STUDENT', 'PARENT', 'USTAD_APPLICANT', 'CHILD', 'STAFF']).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
});
export type UserQuery = z.infer<typeof userQuerySchema>;
