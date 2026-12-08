import { Injectable, Logger } from '@nestjs/common';
import type { ParticipantRole } from '../../../generated/prisma/client.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { reconcile, type RoomConnection } from '../domain/attendance-reconcile.js';
import { LiveKitWebhookUseCase } from './livekit-webhook.use-case.js';
import { roomName } from './views.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROLES: ReadonlySet<string> = new Set(['USTAD', 'STUDENT', 'GUARDIAN']);

/**
 * Keeps attendance true when webhooks are lost (ARCHITECTURE §5.7): compares
 * the record with who LiveKit says is in the room and with the classroom's
 * presence heartbeats, and adds the missing joins and leaves.
 */
@Injectable()
export class AttendanceReconciler {
  private readonly logger = new Logger(AttendanceReconciler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LiveKitService,
    private readonly webhook: LiveKitWebhookUseCase,
  ) {}

  /** Returns how many joins and leaves were added. */
  async reconcile(sessionId: string, now: Date = new Date()): Promise<number> {
    const [events, pings, room] = await Promise.all([
      this.prisma.connectionEvent.findMany({
        where: { sessionId, role: { not: 'OBSERVER' } },
        select: { participantSid: true, userId: true, role: true, type: true, occurredAt: true },
      }),
      this.prisma.classPresencePing.findMany({ where: { sessionId } }),
      this.livekit.listParticipants(roomName(sessionId)),
    ]);
    const connections = room === null ? null : room.flatMap((p) => this.toConnection(p));
    const added = reconcile(events, connections, pings, now);
    if (added.length === 0) {
      return 0;
    }
    const { count } = await this.prisma.$transaction(async (tx) => {
      const result = await tx.connectionEvent.createMany({
        data: added.map((event) => ({
          sessionId,
          userId: event.userId,
          role: event.role,
          type: event.type,
          occurredAt: event.occurredAt,
          providerEventId: `reconcile:${event.type}:${event.participantSid}`,
          participantSid: event.participantSid,
        })),
        skipDuplicates: true,
      });
      if (result.count > 0) {
        await this.webhook.refreshLiveStatus(tx, sessionId, now);
      }
      return result;
    });
    if (count > 0) {
      this.logger.log(
        { sessionId, added: added.map((event) => `${event.type}:${event.source}`) },
        'Reconciled attendance',
      );
    }
    return count;
  }

  private toConnection(participant: {
    identity: string;
    sid: string;
    joinedAtMs: number;
    metadata: string;
  }): RoomConnection[] {
    // Observers and unknown identities never count toward attendance.
    if (!UUID.test(participant.identity) || !participant.sid) {
      return [];
    }
    let role: ParticipantRole | null = null;
    try {
      const parsed = JSON.parse(participant.metadata || '{}') as { role?: unknown };
      if (typeof parsed.role === 'string' && ROLES.has(parsed.role)) {
        role = parsed.role as ParticipantRole;
      }
    } catch {
      role = null;
    }
    if (!role) {
      return [];
    }
    return [
      {
        participantSid: participant.sid,
        userId: participant.identity,
        role,
        joinedAt: participant.joinedAtMs > 0 ? new Date(participant.joinedAtMs) : null,
      },
    ];
  }
}
