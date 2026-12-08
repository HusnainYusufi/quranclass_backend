import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { summarizeProgress } from '../domain/progress.js';
import { surah } from '../domain/quran.js';
import { LearningRepository } from '../infrastructure/learning.repository.js';
import type { ProgressView } from '../learning.contracts.js';
import { LearnerInsights } from './learner-insights.js';
import { LearningAccess } from './learning-access.js';
import { toAssessmentBrief } from './views.js';

const RECENT = 10;

function oneDecimal(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10) / 10;
}

/** `GET /students/:id/progress` (PRD §14, AC-23). */
@Injectable()
export class ProgressQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LearningRepository,
    private readonly access: LearningAccess,
    private readonly insights: LearnerInsights,
  ) {}

  async get(actor: Actor, studentId: string): Promise<ProgressView> {
    await this.access.forStudent(actor, studentId);
    const where = { studentId, status: 'SUBMITTED' as const };
    const [records, averages, count, recent, insights] = await Promise.all([
      this.prisma.progressRecord.findMany({
        // Qaida lessons once wrote reading progress by mistake; they add none.
        where: { studentId, NOT: { kind: 'NAZRA', lessonType: 'QAIDA_LESSON' } },
        select: { kind: true, surahNumber: true, fromAyah: true, toAyah: true },
      }),
      this.prisma.assessment.aggregate({
        where,
        _avg: {
          fluency: true,
          pronunciation: true,
          memorizationAccuracy: true,
          preparation: true,
          recitationMistakes: true,
          tajweedMistakes: true,
          hesitations: true,
          teacherPrompts: true,
        },
      }),
      this.prisma.assessment.count({ where }),
      this.repository.recentSubmitted(studentId, RECENT),
      this.insights.full(studentId),
    ]);
    const summary = summarizeProgress(
      records.map((record) => ({
        kind: record.kind,
        surah: record.surahNumber,
        fromAyah: record.fromAyah,
        toAyah: record.toAyah,
      })),
    );
    const avg = averages._avg;
    return {
      studentId,
      memorization: summary.memorization,
      revision: summary.revision,
      nazra: summary.nazra,
      surahs: summary.surahs.map((coverage) => {
        const meta = surah(coverage.surah);
        return {
          surah: coverage.surah,
          transliteration: meta?.transliteration ?? '',
          nameArabic: meta?.nameArabic ?? '',
          ayahCount: coverage.ayahCount,
          memorized: coverage.memorized,
          revised: coverage.revised,
          read: coverage.read,
          memorizedRanges: coverage.memorizedRanges.map((range) => ({
            fromAyah: range.fromAyah,
            toAyah: range.toAyah,
          })),
        };
      }),
      assessmentsSubmitted: count,
      averages: {
        fluency: oneDecimal(avg.fluency),
        pronunciation: oneDecimal(avg.pronunciation),
        memorizationAccuracy: oneDecimal(avg.memorizationAccuracy),
        preparation: oneDecimal(avg.preparation),
        recitationMistakes: oneDecimal(avg.recitationMistakes),
        tajweedMistakes: oneDecimal(avg.tajweedMistakes),
        hesitations: oneDecimal(avg.hesitations),
        teacherPrompts: oneDecimal(avg.teacherPrompts),
      },
      recentAssessments: recent.map(toAssessmentBrief),
      ...insights,
    };
  }
}
