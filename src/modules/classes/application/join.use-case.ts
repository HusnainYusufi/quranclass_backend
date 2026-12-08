import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError } from '../../../common/errors/domain-error.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { SettingsFacade } from '../../settings/index.js';
import { StudentsFacade } from '../../students/index.js';
import type { JoinTokenView } from '../classes.contracts.js';
import { joinBlock, joinWindow } from '../domain/join-window.js';
import { SessionAccess } from './session-access.js';
import { roomName } from './views.js';

const TOKEN_TTL_SECONDS = 10 * 60;
/** LiveKit closes a room this long after the last participant leaves. */
const ROOM_EMPTY_TIMEOUT_SECONDS = 10 * 60;

/** `POST /classes/:id/join-token` (PRD §10, ARCHITECTURE §5.7). */
@Injectable()
export class JoinUseCase {
  constructor(
    private readonly access: SessionAccess,
    private readonly settings: SettingsFacade,
    private readonly livekit: LiveKitService,
    private readonly students: StudentsFacade,
  ) {}

  async joinToken(actor: Actor, sessionId: string): Promise<JoinTokenView> {
    const { session, role, teacher, student } = await this.access.requireParticipant(
      actor,
      sessionId,
    );
    // A suspended or deactivated Ustad's classes never open (PRD §20, §28).
    if (teacher.status !== 'ACTIVE') {
      throw new InvalidStateError(
        'class-teacher-unavailable',
        'This class is not available. Our team will contact you.',
      );
    }
    // The learner must be active, not archived, guardian-confirmed if a minor,
    // and have accepted class monitoring (PRD §11, §28).
    if (role !== 'USTAD') {
      await this.students.assertMayAttend(student.id);
    }
    const [earlyJoinMinutes, showObserverPresence, learnerScreenShare, chatEnabled] =
      await Promise.all([
        this.settings.get('classes.earlyJoinMinutes'),
        this.settings.get('moderation.showObserverPresence'),
        this.settings.get('classes.learnerScreenShare'),
        this.settings.get('classes.chatEnabled'),
      ]);
    const canShareScreen = role === 'USTAD' || learnerScreenShare;
    const now = new Date();
    const block = joinBlock(session, earlyJoinMinutes, now);
    if (block) {
      const window = joinWindow(session, earlyJoinMinutes);
      throw new InvalidStateError(`class-${block}`, BLOCK_MESSAGES[block], {
        status: session.status,
        opensAt: window.opensAt.toISOString(),
        closesAt: window.closesAt.toISOString(),
      });
    }
    const room = roomName(session.id);
    const name =
      role === 'USTAD'
        ? teacher.displayName
        : role === 'STUDENT'
          ? student.fullName
          : actor.fullName;
    const token = await this.livekit.createToken({
      room,
      identity: actor.userId,
      name,
      metadata: JSON.stringify({ role, sessionId: session.id }),
      ttlSeconds: TOKEN_TTL_SECONDS,
      mode: 'participant',
      canShareScreen,
    });
    // Pre-create the room without delaying the join; LiveKit also creates it on first join.
    void this.livekit.ensureRoom(room, ROOM_EMPTY_TIMEOUT_SECONDS);
    return {
      url: this.livekit.publicUrl,
      token,
      room,
      identity: actor.userId,
      role,
      expiresAt: new Date(now.getTime() + TOKEN_TTL_SECONDS * 1000).toISOString(),
      monitoringNotice: true,
      showObserverPresence,
      canShareScreen,
      chatEnabled,
    };
  }
}

const BLOCK_MESSAGES = {
  'not-confirmed': 'This class is not confirmed yet. It opens once the payment is verified.',
  finished: 'This class has ended.',
  'too-early': 'The classroom is not open yet.',
  'too-late': 'This class has ended.',
} as const;
