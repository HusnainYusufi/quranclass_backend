import { Injectable } from '@nestjs/common';
import { IdentityFacade } from '../../identity/index.js';
import { StudentsFacade } from '../../students/index.js';
import { TeachersFacade } from '../../teachers/index.js';

export interface PartyNames {
  readonly teachers: ReadonlyMap<string, string>;
  readonly students: ReadonlyMap<string, string>;
}

/** Display names for staff lists, through the owning modules' facades. */
@Injectable()
export class LearningNames {
  constructor(
    private readonly teachers: TeachersFacade,
    private readonly students: StudentsFacade,
    private readonly identity: IdentityFacade,
  ) {}

  /** Ustad display names and learner full names for rows that reference them. */
  async parties(
    rows: readonly { teacherId: string | null; studentId: string | null }[],
  ): Promise<PartyNames> {
    const teacherIds = unique(rows.map((row) => row.teacherId));
    const studentIds = unique(rows.map((row) => row.studentId));
    const [teachers, students] = await Promise.all([
      teacherIds.length ? this.teachers.findSummaries(teacherIds) : new Map(),
      studentIds.length ? this.students.findSummaries(studentIds) : new Map(),
    ]);
    return {
      teachers: new Map([...teachers].map(([id, teacher]) => [id, teacher.displayName as string])),
      students: new Map([...students].map(([id, student]) => [id, student.fullName as string])),
    };
  }

  /** Full names of user accounts, for example curriculum authors. */
  async users(userIds: readonly (string | null)[]): Promise<ReadonlyMap<string, string>> {
    const ids = unique(userIds);
    if (ids.length === 0) {
      return new Map();
    }
    const contacts = await this.identity.findContacts(ids);
    return new Map([...contacts].map(([id, contact]) => [id, contact.fullName]));
  }
}

const unique = (values: readonly (string | null)[]): string[] => [
  ...new Set(values.filter((value): value is string => value !== null)),
];
