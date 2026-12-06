import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import type { ClassSession, Prisma } from '../../../generated/prisma/client.js';
import { type StudentSummary, StudentsFacade } from '../../students/index.js';
import { type TeacherSummary, TeachersFacade } from '../../teachers/index.js';
import type { ClassRole } from '../classes.contracts.js';
import { SessionRepository } from '../infrastructure/session.repository.js';

export interface SessionContext {
  readonly session: ClassSession;
  readonly role: ClassRole;
  readonly teacher: TeacherSummary;
  readonly student: StudentSummary;
}

export interface ParticipantScope {
  readonly where: Prisma.ClassSessionWhereInput;
  readonly teacherId: string | null;
}

export function classNotFound(): NotFoundError {
  return new NotFoundError('class-not-found', 'The class does not exist.');
}

/**
 * Who may see and join a session (ARCHITECTURE §8): its Ustad, the learner,
 * or a guardian of the learner. Everyone else gets 404, so session IDs leak nothing.
 */
@Injectable()
export class SessionAccess {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly teachers: TeachersFacade,
    private readonly students: StudentsFacade,
  ) {}

  async requireParticipant(actor: Actor, sessionId: string): Promise<SessionContext> {
    const session = await this.sessions.findById(sessionId);
    if (!session) {
      throw classNotFound();
    }
    const [teacher, students] = await Promise.all([
      this.teachers.findSummary(session.teacherId),
      this.students.findSummaries([session.studentId]),
    ]);
    const student = students.get(session.studentId);
    if (!teacher || !student) {
      throw classNotFound();
    }
    const role = await this.roleOf(actor, session, teacher, student);
    if (!role) {
      throw classNotFound();
    }
    return { session, role, teacher, student };
  }

  async roleOf(
    actor: Actor,
    session: ClassSession,
    teacher: TeacherSummary,
    student: StudentSummary,
  ): Promise<ClassRole | null> {
    if (teacher.userId === actor.userId) {
      return 'USTAD';
    }
    if (student.userId === actor.userId) {
      return 'STUDENT';
    }
    return (await this.students.canActFor(actor.userId, session.studentId)) ? 'GUARDIAN' : null;
  }

  /** Sessions the actor takes part in: as the Ustad, as the learner, or as a guardian. */
  async scopeFor(actor: Actor): Promise<ParticipantScope | null> {
    const [teacher, studentIds] = await Promise.all([
      this.teachers.findByUserId(actor.userId),
      this.students.studentIdsForUser(actor.userId),
    ]);
    const parties: Prisma.ClassSessionWhereInput[] = [
      ...(teacher ? [{ teacherId: teacher.id }] : []),
      ...(studentIds.length > 0 ? [{ studentId: { in: studentIds } }] : []),
    ];
    if (parties.length === 0) {
      return null;
    }
    return { where: { OR: parties }, teacherId: teacher?.id ?? null };
  }

  /** Names for a set of sessions, in two queries. */
  async parties(sessions: readonly ClassSession[]): Promise<{
    teachers: ReadonlyMap<string, TeacherSummary>;
    students: ReadonlyMap<string, StudentSummary>;
  }> {
    const [teachers, students] = await Promise.all([
      this.teachers.findSummaries(sessions.map((session) => session.teacherId)),
      this.students.findSummaries(sessions.map((session) => session.studentId)),
    ]);
    return { teachers, students };
  }
}
