import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Permission } from '../../../common/auth/permissions.js';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { Env } from '../../../config/env.js';
import type { Interview, TeacherApplication } from '../../../generated/prisma/client.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import {
  interviewJoinBlock,
  interviewRoomName,
  interviewWindow,
} from '../domain/interview-window.js';
import type {
  InterviewJoinTokenView,
  InterviewRole,
  InterviewRoomView,
} from '../lifecycle.contracts.js';

const TOKEN_TTL_SECONDS = 10 * 60;
const ROOM_EMPTY_TIMEOUT_SECONDS = 10 * 60;

type InterviewWithApplication = Interview & {
  application: Pick<TeacherApplication, 'id' | 'userId' | 'displayName'>;
};

/**
 * The in-platform interview room (PRD §6): a LiveKit room for the applicant,
 * the assigned interviewer and staff who approve Ustads. Open from 15 minutes
 * before the start until 30 minutes after the planned end. Interviews are not
 * recorded.
 */
@Injectable()
export class InterviewRoomUseCases {
  private readonly staffMfaRequired: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
    private readonly livekit: LiveKitService,
    private readonly audit: AuditFacade,
    config: ConfigService<Env, true>,
  ) {
    this.staffMfaRequired = config.get('STAFF_MFA_REQUIRED', { infer: true });
  }

  /** `GET /interviews/:id`: what the room page shows before joining. */
  async get(actor: Actor, interviewId: string): Promise<InterviewRoomView> {
    const { interview, role } = await this.access(actor, interviewId);
    const contacts = await this.identity.findContacts([interview.interviewerId]);
    const window = interviewWindow(interview);
    return {
      id: interview.id,
      applicationId: interview.applicationId,
      applicantName: interview.application.displayName,
      interviewerName: contacts.get(interview.interviewerId)?.fullName ?? null,
      scheduledAt: interview.scheduledAt.toISOString(),
      durationMinutes: interview.durationMinutes,
      mode: interview.mode,
      meetingUrl: interview.meetingUrl,
      location: interview.location,
      status: interview.status,
      role,
      opensAt: window.opensAt.toISOString(),
      closesAt: window.closesAt.toISOString(),
    };
  }

  /** `POST /interviews/:id/join-token`. */
  async joinToken(actor: Actor, interviewId: string): Promise<InterviewJoinTokenView> {
    const { interview, role } = await this.access(actor, interviewId);
    const now = new Date();
    const block = interviewJoinBlock(interview, now);
    if (block) {
      const window = interviewWindow(interview);
      throw new InvalidStateError(`interview-${block}`, BLOCK_MESSAGES[block], {
        status: interview.status,
        opensAt: window.opensAt.toISOString(),
        closesAt: window.closesAt.toISOString(),
      });
    }
    const room = interviewRoomName(interview.id);
    const name = role === 'APPLICANT' ? interview.application.displayName : actor.fullName;
    const token = await this.livekit.createToken({
      room,
      identity: actor.userId,
      name,
      metadata: JSON.stringify({ role, interviewId: interview.id }),
      ttlSeconds: TOKEN_TTL_SECONDS,
      mode: 'participant',
      canShareScreen: true,
    });
    void this.livekit.ensureRoom(room, ROOM_EMPTY_TIMEOUT_SECONDS);
    if (role !== 'APPLICANT') {
      await this.audit.record({
        actorId: actor.userId,
        action: 'interview.joined',
        entityType: 'teacher_application',
        entityId: interview.applicationId,
        metadata: { interviewId: interview.id, role },
      });
    }
    return {
      url: this.livekit.publicUrl,
      token,
      room,
      identity: actor.userId,
      role,
      expiresAt: new Date(now.getTime() + TOKEN_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /** The applicant, the interviewer, or approving staff. Everyone else gets 404. */
  private async access(
    actor: Actor,
    interviewId: string,
  ): Promise<{ interview: InterviewWithApplication; role: InterviewRole }> {
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId },
      include: { application: { select: { id: true, userId: true, displayName: true } } },
    });
    if (!interview) {
      throw interviewNotFound();
    }
    if (interview.application.userId === actor.userId) {
      return { interview, role: 'APPLICANT' };
    }
    if (interview.interviewerId === actor.userId) {
      return { interview, role: 'INTERVIEWER' };
    }
    const staff =
      (!this.staffMfaRequired || actor.mfa) &&
      (actor.permissions.has(Permission.TeachersApprove) ||
        actor.permissions.has(Permission.InterviewsManage));
    if (staff) {
      return { interview, role: 'STAFF' };
    }
    throw interviewNotFound();
  }
}

function interviewNotFound(): NotFoundError {
  return new NotFoundError('interview-not-found', 'The interview does not exist.');
}

const BLOCK_MESSAGES = {
  'not-in-platform': 'This interview does not take place in Quran Class.',
  'not-scheduled': 'This interview is no longer scheduled.',
  'too-early': 'The interview room is not open yet.',
  'too-late': 'The interview room has closed.',
} as const;
