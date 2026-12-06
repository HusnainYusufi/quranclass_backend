import { Injectable } from '@nestjs/common';
import type { Permission } from '../../../common/auth/permissions.js';
import { IdentityFacade } from '../../identity/index.js';
import { StudentsFacade } from '../../students/index.js';
import { TeachersFacade } from '../../teachers/index.js';

/** Looks up who to tell, through the owning modules' facades. */
@Injectable()
export class Recipients {
  constructor(
    private readonly identity: IdentityFacade,
    private readonly students: StudentsFacade,
    private readonly teachers: TeachersFacade,
  ) {}

  async teacher(teacherId: string): Promise<{ userId: string | null; name: string }> {
    const teacher = await this.teachers.findSummary(teacherId);
    return { userId: teacher?.userId ?? null, name: teacher?.displayName ?? '' };
  }

  /** Guardians with an account (primary first), then the learner if they log in. */
  learnerContacts(studentId: string): Promise<string[]> {
    return this.students.contactUserIds(studentId);
  }

  async studentName(studentId: string): Promise<string> {
    const summaries = await this.students.findSummaries([studentId]);
    return summaries.get(studentId)?.fullName ?? '';
  }

  /** Staff holding a permission, excluding anyone in `except`. */
  async staff(permission: Permission, except: readonly string[] = []): Promise<string[]> {
    const ids = await this.identity.usersWithPermission(permission);
    const skip = new Set(except);
    return ids.filter((id) => !skip.has(id));
  }
}
