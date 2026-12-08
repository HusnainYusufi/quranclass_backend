import { Injectable } from '@nestjs/common';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import { IdentityFacade } from '../../identity/index.js';
import { ApplicationRepository } from '../infrastructure/application.repository.js';
import { TeacherRepository } from '../infrastructure/teacher.repository.js';
import type {
  AdminApplicationView,
  AdminInterviewView,
  AdminTeacherListQuery,
  AdminTeacherView,
  ApplicationListQuery,
  ApplicationSummary,
  InterviewListQuery,
  TeacherDirectoryEntry,
  TeacherDirectoryQuery,
} from '../teachers.contracts.js';
import {
  toAdminApplicationView,
  toAdminInterviewView,
  toAdminTeacher,
  toApplicationSummary,
} from './views.js';

@Injectable()
export class AdminQueries {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly teachers: TeacherRepository,
    private readonly identity: IdentityFacade,
  ) {}

  async listApplications(query: ApplicationListQuery): Promise<Page<ApplicationSummary>> {
    // Drafts are private to the applicant until submitted.
    const status = query.status ? { status: query.status } : { status: { not: 'DRAFT' as const } };
    const where = query.q
      ? {
          ...status,
          OR: [
            { displayName: { contains: query.q, mode: 'insensitive' as const } },
            { userId: { in: await this.identity.findUserIdsMatching(query.q) } },
          ],
        }
      : status;
    const rows = await this.applications.list(where, query.cursor, query.limit);
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toApplicationSummary), nextCursor: page.nextCursor };
  }

  async getApplication(id: string): Promise<AdminApplicationView> {
    const application = await this.applications.findFull(id);
    if (!application || application.status === 'DRAFT') {
      throw new NotFoundError('application-not-found', 'The application does not exist.');
    }
    const [contacts, duplicateCnic] = await Promise.all([
      this.identity.findContacts([application.userId]),
      application.cnicIndex
        ? this.applications.cnicUsedElsewhere(application.cnicIndex, application.teacherId)
        : Promise.resolve(false),
    ]);
    return toAdminApplicationView(application, contacts.get(application.userId), duplicateCnic);
  }

  /** `GET /admin/interviews`: the interviews board, in schedule order. */
  async listInterviews(query: InterviewListQuery): Promise<Page<AdminInterviewView>> {
    const scheduledAt = {
      ...(query.from ? { gte: query.from } : {}),
      ...(query.to ? { lt: query.to } : {}),
    };
    const rows = await this.applications.listInterviews(
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.interviewerId ? { interviewerId: query.interviewerId } : {}),
        ...(query.from || query.to ? { scheduledAt } : {}),
      },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    const names = await this.identity.findContacts(
      page.items.map((interview) => interview.interviewerId),
    );
    return {
      items: page.items.map((interview) =>
        toAdminInterviewView(interview, names.get(interview.interviewerId)?.fullName ?? null),
      ),
      nextCursor: page.nextCursor,
    };
  }

  /** Names, status and rank only, for pickers; applicants are left out. */
  async teacherDirectory(query: TeacherDirectoryQuery): Promise<Page<TeacherDirectoryEntry>> {
    const rows = await this.teachers.list(
      {
        status: query.status ?? { not: 'APPLICANT' },
        ...(query.q ? { displayName: { contains: query.q, mode: 'insensitive' } } : {}),
      },
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    return {
      items: page.items.map(({ id, displayName, status, rank }) => ({
        id,
        displayName,
        status,
        rank,
      })),
      nextCursor: page.nextCursor,
    };
  }

  async listTeachers(query: AdminTeacherListQuery): Promise<Page<AdminTeacherView>> {
    const where = query.status
      ? { status: query.status }
      : { status: { not: 'APPLICANT' as const } };
    const rows = await this.teachers.list(where, query.cursor, query.limit);
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toAdminTeacher), nextCursor: page.nextCursor };
  }
}
