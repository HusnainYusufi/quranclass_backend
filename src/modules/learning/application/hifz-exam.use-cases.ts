import { Injectable } from '@nestjs/common';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ForbiddenError,
  InvalidInputError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { HifzExam, Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { StudentsFacade } from '../../students/index.js';
import {
  assertOpen,
  decideExam,
  examJuz,
  juzCoverage,
  type JuzResult,
} from '../domain/hifz-exam.js';
import type {
  HifzExamListQuery,
  HifzExamView,
  RecordHifzResultsBody,
  ScheduleHifzExamBody,
} from '../learning.contracts.js';
import { LearningAccess } from './learning-access.js';

type ExamWithCertificates = HifzExam & { certificates: { id: string }[] };

/**
 * Hifz completion exams (PRD §15, AC-38): academic staff schedule an exam
 * with an examiner; the examiner records per-Juz results; a passed exam is
 * what a Hifz certificate rests on.
 */
@Injectable()
export class HifzExamUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LearningAccess,
    private readonly students: StudentsFacade,
    private readonly identity: IdentityFacade,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
  ) {}

  /** Staff who may examine: academic reviewers (assessments.review). */
  async examiners(): Promise<{ items: { userId: string; fullName: string }[] }> {
    const ids = await this.identity.usersWithPermission(Permission.AssessmentsReview);
    const contacts = await this.identity.findContacts(ids);
    return {
      items: [...contacts.values()]
        .map((c) => ({ userId: c.id, fullName: c.fullName }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    };
  }

  async schedule(actor: Actor, body: ScheduleHifzExamBody): Promise<HifzExamView> {
    const juz = examJuz(body.kind, body.juz);
    const [students, examiners] = await Promise.all([
      this.students.findSummaries([body.studentId]),
      this.identity.usersWithPermission(Permission.AssessmentsReview),
    ]);
    if (!students.has(body.studentId)) {
      throw new NotFoundError('student-not-found', 'The learner does not exist.');
    }
    if (!examiners.includes(body.examinerId)) {
      throw new InvalidInputError('examiner-not-found', 'Choose an examiner from the staff list.');
    }
    const exam = await this.prisma.$transaction(async (tx) => {
      const created = await tx.hifzExam.create({
        data: {
          studentId: body.studentId,
          kind: body.kind,
          juz,
          scheduledFor: body.scheduledFor,
          examinerId: body.examinerId,
          notes: body.notes ?? null,
          createdById: actor.userId,
        },
        include: { certificates: { select: { id: true } } },
      });
      await this.record(actor, 'hifz_exam.scheduled', created.id, tx, {
        studentId: body.studentId,
        kind: body.kind,
        juz,
      });
      await this.events.publish(tx, 'hifz_exam.scheduled', {
        examId: created.id,
        studentId: body.studentId,
        examinerId: body.examinerId,
        scheduledFor: body.scheduledFor.toISOString(),
      });
      return created;
    });
    return (await this.views([exam]))[0] as HifzExamView;
  }

  /** The examiner, or an academic supervisor, records the per-Juz results. */
  async recordResults(
    actor: Actor,
    id: string,
    body: RecordHifzResultsBody,
  ): Promise<HifzExamView> {
    const exam = await this.load(id);
    if (
      exam.examinerId !== actor.userId &&
      !this.access.hasStaff(actor, Permission.AssessmentsReview)
    ) {
      throw new ForbiddenError(
        'not-the-examiner',
        'Only the examiner or an academic supervisor can record results.',
      );
    }
    assertOpen(exam.status);
    const results: JuzResult[] = body.results.map((result) => ({
      juz: result.juz,
      score: result.score,
      mistakes: result.mistakes,
      passed: result.passed,
      note: result.note ?? null,
    }));
    const status = decideExam(exam.juz, results);
    const coverage = await this.coverage(exam.studentId, exam.juz);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.hifzExam.update({
        where: { id },
        data: {
          status,
          results: results as unknown as Prisma.InputJsonValue,
          coverage: coverage as unknown as Prisma.InputJsonValue,
          notes: body.notes ?? exam.notes,
          decidedById: actor.userId,
          decidedAt: now,
        },
      });
      await this.record(actor, 'hifz_exam.decided', id, tx, { status });
      await this.events.publish(tx, 'hifz_exam.decided', {
        examId: id,
        studentId: exam.studentId,
        passed: status === 'PASSED',
      });
    });
    return this.get(actor, id);
  }

  async cancel(actor: Actor, id: string, reason: string): Promise<HifzExamView> {
    const exam = await this.load(id);
    assertOpen(exam.status);
    await this.prisma.$transaction(async (tx) => {
      await tx.hifzExam.update({ where: { id }, data: { status: 'CANCELLED', notes: reason } });
      await this.record(actor, 'hifz_exam.cancelled', id, tx, { reason });
    });
    return this.get(actor, id);
  }

  async get(actor: Actor, id: string): Promise<HifzExamView> {
    const exam = await this.load(id);
    if (!this.isExamStaff(actor) && exam.examinerId !== actor.userId) {
      await this.access.forStudent(actor, exam.studentId).catch(() => {
        throw examNotFound();
      });
    }
    return (await this.views([exam]))[0] as HifzExamView;
  }

  async adminList(query: HifzExamListQuery): Promise<Page<HifzExamView>> {
    const rows = await this.prisma.hifzExam.findMany({
      where: {
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: { certificates: { select: { id: true } } },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: await this.views(page.items), nextCursor: page.nextCursor };
  }

  async listForStudent(actor: Actor, studentId: string): Promise<{ items: HifzExamView[] }> {
    await this.access.forStudent(actor, studentId);
    const rows = await this.prisma.hifzExam.findMany({
      where: { studentId },
      include: { certificates: { select: { id: true } } },
      orderBy: { scheduledFor: 'desc' },
      take: 50,
    });
    return { items: await this.views(rows) };
  }

  private isExamStaff(actor: Actor): boolean {
    return this.access.hasStaff(
      actor,
      Permission.AssessmentsReview,
      Permission.CertificatesApprove,
    );
  }

  private async coverage(studentId: string, juz: readonly number[]) {
    const memorized = await this.prisma.progressRecord.findMany({
      where: { studentId, kind: 'MEMORIZATION' },
      select: { surahNumber: true, fromAyah: true, toAyah: true },
    });
    return juzCoverage(
      memorized.map((row) => ({
        surah: row.surahNumber,
        fromAyah: row.fromAyah,
        toAyah: row.toAyah,
      })),
      juz,
    );
  }

  private async load(id: string): Promise<ExamWithCertificates> {
    const exam = await this.prisma.hifzExam.findUnique({
      where: { id },
      include: { certificates: { select: { id: true } } },
    });
    if (!exam) {
      throw examNotFound();
    }
    return exam;
  }

  private async views(exams: readonly ExamWithCertificates[]): Promise<HifzExamView[]> {
    const [students, users, live] = await Promise.all([
      this.students.findSummaries(exams.map((exam) => exam.studentId)),
      this.identity.findContacts([
        ...exams.map((exam) => exam.examinerId),
        ...exams.map((exam) => exam.decidedById).filter((id): id is string => id !== null),
      ]),
      Promise.all(
        exams.map((exam) =>
          exam.status === 'SCHEDULED'
            ? this.coverage(exam.studentId, exam.juz)
            : Promise.resolve(null),
        ),
      ),
    ]);
    return exams.map((exam, index) => ({
      id: exam.id,
      studentId: exam.studentId,
      studentName: students.get(exam.studentId)?.fullName ?? null,
      kind: exam.kind,
      juz: exam.juz,
      scheduledFor: exam.scheduledFor,
      examinerId: exam.examinerId,
      examinerName: users.get(exam.examinerId)?.fullName ?? null,
      status: exam.status,
      results: Array.isArray(exam.results)
        ? (exam.results as unknown as HifzExamView['results'])
        : [],
      coverage:
        live[index] ??
        (Array.isArray(exam.coverage)
          ? (exam.coverage as unknown as HifzExamView['coverage'])
          : []),
      notes: exam.notes,
      decidedAt: exam.decidedAt,
      decidedByName: exam.decidedById ? (users.get(exam.decidedById)?.fullName ?? null) : null,
      certificateIds: exam.certificates.map((certificate) => certificate.id),
      createdAt: exam.createdAt,
    }));
  }

  private record(
    actor: Actor,
    action: string,
    examId: string,
    tx: Tx,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'hifz_exam', entityId: examId, metadata },
      tx,
    );
  }
}

function examNotFound(): NotFoundError {
  return new NotFoundError('hifz-exam-not-found', 'The Hifz exam does not exist.');
}
