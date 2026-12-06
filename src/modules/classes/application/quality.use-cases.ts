import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { SettingsFacade } from '../../settings/index.js';
import type { QualityBatch, QualitySummary } from '../classes.contracts.js';
import { SessionAccess } from './session-access.js';

const MINUTE = 60_000;

/** Call quality samples from the classroom client (ARCHITECTURE §5.7, "Measurement"). */
@Injectable()
export class QualityUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SessionAccess,
    private readonly settings: SettingsFacade,
  ) {}

  /** Stores samples taken while the room was open; others are dropped. Returns the count kept. */
  async record(actor: Actor, sessionId: string, batch: QualityBatch): Promise<number> {
    const { session } = await this.access.requireParticipant(actor, sessionId);
    const [early, grace] = await Promise.all([
      this.settings.get('classes.earlyJoinMinutes'),
      this.settings.get('attendance.graceMinutes'),
    ]);
    const from = session.startsAt.getTime() - (early + 5) * MINUTE;
    const to = Math.min(session.endsAt.getTime() + (grace + 30) * MINUTE, Date.now() + MINUTE);
    const kept = batch.samples.filter((sample) => {
      const at = sample.sampledAt.getTime();
      return at >= from && at <= to;
    });
    if (kept.length === 0) {
      return 0;
    }
    await this.prisma.qualitySample.createMany({
      data: kept.map((sample) => ({
        sessionId,
        userId: actor.userId,
        sampledAt: sample.sampledAt,
        rttMs: sample.rttMs ?? null,
        jitterMs: sample.jitterMs ?? null,
        packetLossBp: sample.packetLossBp ?? null,
        audioBitrateKbps: sample.audioBitrateKbps ?? null,
        videoBitrateKbps: sample.videoBitrateKbps ?? null,
        quality: sample.quality ?? null,
        audioOnly: sample.audioOnly,
      })),
    });
    return kept.length;
  }

  async summary(sessionId: string): Promise<QualitySummary> {
    const exists = await this.prisma.classSession.count({ where: { id: sessionId } });
    if (exists === 0) {
      throw new NotFoundError('class-not-found', 'The class does not exist.');
    }
    const samples = await this.prisma.qualitySample.findMany({
      where: { sessionId },
      orderBy: { sampledAt: 'asc' },
    });
    const byUser = new Map<string, typeof samples>();
    for (const sample of samples) {
      byUser.set(sample.userId, [...(byUser.get(sample.userId) ?? []), sample]);
    }
    return {
      sessionId,
      participants: [...byUser.entries()].map(([userId, rows]) => {
        const rtts = numbers(rows.map((row) => row.rttMs));
        const jitters = numbers(rows.map((row) => row.jitterMs));
        const losses = numbers(rows.map((row) => row.packetLossBp));
        const first = rows[0];
        const last = rows.at(-1);
        return {
          userId,
          samples: rows.length,
          avgRttMs: average(rtts),
          p95RttMs: percentile(rtts, 95),
          avgJitterMs: average(jitters),
          avgPacketLossPercent: losses.length ? round2(sum(losses) / losses.length / 100) : null,
          maxPacketLossPercent: losses.length ? round2(Math.max(...losses) / 100) : null,
          audioOnlyPercent: Math.round(
            (rows.filter((row) => row.audioOnly).length * 100) / rows.length,
          ),
          lastQuality: rows.findLast((row) => row.quality !== null)?.quality ?? null,
          firstSampleAt: (first?.sampledAt ?? new Date()).toISOString(),
          lastSampleAt: (last?.sampledAt ?? new Date()).toISOString(),
        };
      }),
    };
  }
}

const numbers = (values: readonly (number | null)[]): number[] =>
  values.filter((value): value is number => value !== null);
const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);
const average = (values: readonly number[]): number | null =>
  values.length ? Math.round(sum(values) / values.length) : null;
const round2 = (value: number): number => Math.round(value * 100) / 100;

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? null;
}
