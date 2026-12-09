import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { ClassesFacade } from '../../classes/index.js';
import {
  attendanceStats,
  type AttendanceStats,
  mistakeHotspots,
  mistakeTrend,
} from '../domain/learner-stats.js';
import { type Milestone, milestones } from '../domain/milestones.js';
import { summarizeSkills } from '../domain/progress.js';
import type { ProgressView } from '../learning.contracts.js';

const TREND_WEEKS = 12;
const HOTSPOTS = 10;

/**
 * Per-learner figures computed from classes, assessments and skills (PRD
 * §15): attendance and streak, Qaida and Tajweed skills, mistake trend and
 * hotspots, and milestones. Shared by the progress page and dashboards.
 */
@Injectable()
export class LearnerInsights {
  constructor(
    private readonly prisma: PrismaService,
    private readonly classes: ClassesFacade,
  ) {}

  async attendance(studentId: string): Promise<AttendanceStats> {
    return attendanceStats(await this.classes.learnerFinishedSessions(studentId));
  }

  async full(
    studentId: string,
    now: Date = new Date(),
  ): Promise<
    Pick<ProgressView, 'attendance' | 'skills' | 'mistakeTrend' | 'mistakeHotspots' | 'milestones'>
  > {
    const since = new Date(now.getTime() - (TREND_WEEKS * 7 + 7) * 86_400_000);
    const [sessions, skills, recent, mistakes, memorized, certificates] = await Promise.all([
      this.classes.learnerFinishedSessions(studentId),
      this.prisma.skillRecord.findMany({
        where: { studentId },
        select: { track: true, unit: true, status: true, recordedAt: true },
      }),
      this.prisma.assessment.findMany({
        where: { studentId, status: 'SUBMITTED', submittedAt: { gte: since } },
        select: {
          submittedAt: true,
          recitationMistakes: true,
          tajweedMistakes: true,
          hesitations: true,
          teacherPrompts: true,
          _count: { select: { mistakes: true } },
        },
      }),
      this.prisma.mistakeRecord.findMany({
        where: { assessment: { studentId, status: 'SUBMITTED' } },
        select: {
          surahNumber: true,
          ayahNumber: true,
          kind: true,
          assessment: { select: { submittedAt: true, createdAt: true } },
        },
        take: 5000,
      }),
      this.prisma.progressRecord.findMany({
        where: { studentId, kind: 'MEMORIZATION' },
        select: { surahNumber: true, fromAyah: true, toAyah: true, recordedAt: true },
      }),
      this.prisma.certificate.findMany({
        where: { studentId, status: 'ISSUED', issuedAt: { not: null } },
        select: { kind: true, issuedAt: true },
      }),
    ]);
    const summarizedSkills = summarizeSkills(skills);
    return {
      attendance: attendanceStats(sessions),
      skills: summarizedSkills,
      mistakeTrend: mistakeTrend(
        recent
          .filter((row) => row.submittedAt !== null)
          .map((row) => ({
            submittedAt: row.submittedAt as Date,
            recitationMistakes: row.recitationMistakes,
            tajweedMistakes: row.tajweedMistakes,
            hesitations: row.hesitations,
            teacherPrompts: row.teacherPrompts,
            mistakeCount: row._count.mistakes,
          })),
        TREND_WEEKS,
        now,
      ),
      mistakeHotspots: mistakeHotspots(
        mistakes.map((row) => ({
          surahNumber: row.surahNumber,
          ayahNumber: row.ayahNumber,
          kind: row.kind,
          at: row.assessment.submittedAt ?? row.assessment.createdAt,
        })),
        HOTSPOTS,
      ) as ProgressView['mistakeHotspots'],
      milestones: this.milestonesFrom(sessions, memorized, summarizedSkills, certificates),
    };
  }

  private milestonesFrom(
    sessions: readonly { status: string; startsAt: Date }[],
    memorized: readonly {
      surahNumber: number;
      fromAyah: number;
      toAyah: number;
      recordedAt: Date;
    }[],
    skills: ReturnType<typeof summarizeSkills>,
    certificates: readonly { kind: Milestone['label']; issuedAt: Date | null }[],
  ): Milestone[] {
    return milestones({
      attended: sessions
        .filter((session) => session.status === 'COMPLETED' || session.status === 'INTERRUPTED')
        .map((session) => session.startsAt),
      memorized: memorized.map((record) => ({
        surah: record.surahNumber,
        fromAyah: record.fromAyah,
        toAyah: record.toAyah,
        recordedAt: record.recordedAt,
      })),
      skillsMastered: skills
        .filter((skill) => skill.masteredAt !== null)
        .map((skill) => ({ track: skill.track, unit: skill.unit, at: skill.masteredAt as Date })),
      certificates: certificates
        .filter((certificate) => certificate.issuedAt !== null)
        .map((certificate) => ({
          kind: certificate.kind as never,
          issuedAt: certificate.issuedAt as Date,
        })),
    });
  }
}
