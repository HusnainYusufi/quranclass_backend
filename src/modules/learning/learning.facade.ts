import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';

/** The learning module's API for other modules (reporting, booking). */
@Injectable()
export class LearningFacade {
  constructor(private readonly prisma: PrismaService) {}

  /** Submitted assessments per teacher, for quality reporting. */
  countSubmittedAssessments(teacherId: string): Promise<number> {
    return this.prisma.assessment.count({ where: { teacherId, status: 'SUBMITTED' } });
  }

  /** When the Ustad last submitted an assessment for each learner. */
  async lastSubmittedAt(
    teacherId: string,
    studentIds: readonly string[],
  ): Promise<ReadonlyMap<string, Date>> {
    if (studentIds.length === 0) {
      return new Map();
    }
    const rows = await this.prisma.assessment.groupBy({
      by: ['studentId'],
      where: { teacherId, studentId: { in: [...studentIds] }, status: 'SUBMITTED' },
      _max: { submittedAt: true },
    });
    const latest = new Map<string, Date>();
    for (const row of rows) {
      if (row._max.submittedAt) {
        latest.set(row.studentId, row._max.submittedAt);
      }
    }
    return latest;
  }
}
