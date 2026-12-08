import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidInputError, InvalidStateError } from '../../../common/errors/domain-error.js';
import type { ClassChatMessage, ClassSession } from '../../../generated/prisma/client.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { SettingsFacade } from '../../settings/index.js';
import type { ChatMessageView, ChatSendBody } from '../classes.contracts.js';
import { joinBlock } from '../domain/join-window.js';
import { containsLink } from '../domain/live-class.js';
import { SessionRepository } from '../infrastructure/session.repository.js';
import { classNotFound, SessionAccess } from './session-access.js';
import { StaffNames } from './staff-names.js';
import { roomName } from './views.js';

const HISTORY_LIMIT = 500;
const RETENTION_EVERY_MS = 6 * 3_600_000;

/**
 * In-class text chat (PRD §10, §28 child safety). Every message passes
 * through the API: it is checked (no links from minors unless allowed),
 * logged for moderators, and only then delivered into the room by the
 * server. Text only: no files. Kept for classes.chatRetentionDays.
 */
@Injectable()
export class ChatUseCases implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionRepository,
    private readonly access: SessionAccess,
    private readonly settings: SettingsFacade,
    private readonly livekit: LiveKitService,
    private readonly names: StaffNames,
    private readonly jobs: JobRunner,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('classes.chat-retention', RETENTION_EVERY_MS, () => this.purge());
  }

  async send(actor: Actor, sessionId: string, body: ChatSendBody): Promise<ChatMessageView> {
    const { session, role, teacher, student } = await this.access.requireParticipant(
      actor,
      sessionId,
    );
    const [enabled, early, linksFromMinors] = await Promise.all([
      this.settings.get('classes.chatEnabled'),
      this.settings.get('classes.earlyJoinMinutes'),
      this.settings.get('classes.chatLinksFromMinors'),
    ]);
    if (!enabled) {
      throw new InvalidStateError('chat-disabled', 'Class chat is turned off.');
    }
    if (joinBlock(session, early, new Date()) !== null) {
      throw new InvalidStateError('chat-closed', 'Chat is open only while the classroom is open.');
    }
    const minor = student.managed || student.guardianConsentStatus !== 'NOT_REQUIRED';
    if (role === 'STUDENT' && minor && !linksFromMinors && containsLink(body.body)) {
      throw new InvalidInputError(
        'chat-links-not-allowed',
        'Links cannot be shared in class chat.',
      );
    }
    await this.prisma.classChatMessage.createMany({
      data: [
        {
          sessionId,
          senderId: actor.userId,
          senderRole: role,
          clientId: body.clientId,
          body: body.body,
        },
      ],
      skipDuplicates: true,
    });
    const stored = await this.prisma.classChatMessage.findUniqueOrThrow({
      where: { sessionId_clientId: { sessionId, clientId: body.clientId } },
    });
    const senderName =
      role === 'USTAD'
        ? teacher.displayName
        : role === 'STUDENT'
          ? student.fullName
          : actor.fullName;
    const message = toMessage(stored, senderName);
    await this.livekit.sendData(roomName(session.id), 'chat', { type: 'chat', message });
    return message;
  }

  /** The chat so far, for a participant (re)joining. */
  async list(actor: Actor, sessionId: string): Promise<ChatMessageView[]> {
    const { session } = await this.access.requireParticipant(actor, sessionId);
    return this.history(session);
  }

  /** The full log, for moderators reviewing or observing a class. */
  async adminList(sessionId: string): Promise<ChatMessageView[]> {
    const session = await this.sessions.findById(sessionId);
    if (!session) {
      throw classNotFound();
    }
    return this.history(session);
  }

  /** Deletes chat older than classes.chatRetentionDays. Returns how many went. */
  async purge(now: Date = new Date()): Promise<number> {
    const days = await this.settings.get('classes.chatRetentionDays');
    const { count } = await this.prisma.classChatMessage.deleteMany({
      where: { sentAt: { lt: new Date(now.getTime() - days * 86_400_000) } },
    });
    return count;
  }

  private async history(session: ClassSession): Promise<ChatMessageView[]> {
    const rows = await this.prisma.classChatMessage.findMany({
      where: { sessionId: session.id },
      orderBy: { sentAt: 'asc' },
      take: HISTORY_LIMIT,
    });
    const parties = await this.access.parties([session]);
    const teacher = parties.teachers.get(session.teacherId);
    const student = parties.students.get(session.studentId);
    const others = await this.names.of(
      rows.filter((row) => row.senderRole === 'GUARDIAN').map((row) => row.senderId),
    );
    return rows.map((row) =>
      toMessage(
        row,
        row.senderRole === 'USTAD'
          ? (teacher?.displayName ?? 'Ustad')
          : row.senderRole === 'STUDENT'
            ? (student?.fullName ?? 'Student')
            : (others.get(row.senderId) ?? 'Guardian'),
      ),
    );
  }
}

function toMessage(row: ClassChatMessage, senderName: string): ChatMessageView {
  return {
    id: row.id,
    sessionId: row.sessionId,
    clientId: row.clientId,
    senderId: row.senderId,
    senderRole: row.senderRole,
    senderName,
    body: row.body,
    sentAt: row.sentAt.toISOString(),
  };
}
