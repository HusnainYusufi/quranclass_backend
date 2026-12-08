import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessToken,
  DataPacket_Kind,
  RoomServiceClient,
  TrackSource,
  type VideoGrant,
  type WebhookEvent,
  WebhookReceiver,
} from 'livekit-server-sdk';
import type { Env } from '../../config/env.js';

export interface RoomTokenInput {
  readonly room: string;
  /** Stable participant identity: the user ID. */
  readonly identity: string;
  readonly name: string;
  /** JSON metadata visible to other participants, for example the role. */
  readonly metadata?: string;
  readonly ttlSeconds: number;
  readonly mode: 'participant' | 'observer';
  /** Participants only: may publish a screen share (classes.learnerScreenShare for learners). */
  readonly canShareScreen?: boolean;
}

/** Who is in a room right now, from the media server (attendance reconciliation). */
export interface RoomParticipant {
  readonly identity: string;
  readonly sid: string;
  /** When this connection joined, in milliseconds; 0 if unknown. */
  readonly joinedAtMs: number;
  readonly metadata: string;
}

/** Data message topics the server publishes into class rooms. */
export type RoomTopic = 'chat' | 'reading' | 'class';

/**
 * LiveKit access (PRD §10, ARCHITECTURE §5.7). The API secret never leaves the
 * backend. Participants get short-lived tokens bound to one room; observers
 * get hidden, subscribe-only tokens (PRD §11).
 */
@Injectable()
export class LiveKitService {
  private readonly logger = new Logger(LiveKitService.name);
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly rooms: RoomServiceClient;
  private readonly receiver: WebhookReceiver;
  /** WebSocket URL clients connect to. */
  readonly publicUrl: string;

  constructor(config: ConfigService<Env, true>) {
    this.apiKey = config.get('LIVEKIT_API_KEY', { infer: true });
    this.apiSecret = config.get('LIVEKIT_API_SECRET', { infer: true });
    this.publicUrl = config.get('LIVEKIT_PUBLIC_URL', { infer: true });
    this.rooms = new RoomServiceClient(
      config.get('LIVEKIT_URL', { infer: true }),
      this.apiKey,
      this.apiSecret,
      { requestTimeout: 5 },
    );
    this.receiver = new WebhookReceiver(this.apiKey, this.apiSecret);
  }

  async createToken(input: RoomTokenInput): Promise<string> {
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: input.identity,
      name: input.name,
      ttl: input.ttlSeconds,
      ...(input.metadata ? { metadata: input.metadata } : {}),
    });
    const grant: VideoGrant =
      input.mode === 'observer'
        ? {
            room: input.room,
            roomJoin: true,
            canSubscribe: true,
            canPublish: false,
            canPublishData: false,
            canUpdateOwnMetadata: false,
            hidden: true,
          }
        : {
            room: input.room,
            roomJoin: true,
            canSubscribe: true,
            canPublish: true,
            canPublishData: true,
            canPublishSources: [
              TrackSource.MICROPHONE,
              TrackSource.CAMERA,
              ...(input.canShareScreen === false ? [] : [TrackSource.SCREEN_SHARE]),
            ],
            canUpdateOwnMetadata: false,
          };
    token.addGrant(grant);
    return token.toJwt();
  }

  /**
   * A short token for the pre-join network check: a throwaway room that is
   * not a class room, so its joins never count as attendance.
   */
  async networkTestToken(
    identity: string,
    ttlSeconds: number,
  ): Promise<{ room: string; token: string }> {
    const room = `nettest-${identity}`;
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity,
      name: 'Network check',
      ttl: ttlSeconds,
    });
    token.addGrant({
      room,
      roomJoin: true,
      canSubscribe: false,
      canPublish: true,
      canPublishData: false,
      canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA],
      canUpdateOwnMetadata: false,
    });
    return { room, token: await token.toJwt() };
  }

  /**
   * Publishes a reliable data message from the server into a room. Clients
   * trust chat and reading-position messages only when they come from the
   * server, so every message has passed the API's checks and is logged.
   */
  async sendData(room: string, topic: RoomTopic, payload: unknown): Promise<void> {
    try {
      await this.rooms.sendData(
        room,
        new TextEncoder().encode(JSON.stringify(payload)),
        DataPacket_Kind.RELIABLE,
        { topic },
      );
    } catch (error) {
      // Nobody may be in the room yet; clients fetch the latest state on (re)join.
      this.logger.warn({ err: error, room, topic }, 'Could not send room data');
    }
  }

  /** Participants connected now, or null when the media server cannot be asked. */
  async listParticipants(room: string): Promise<RoomParticipant[] | null> {
    try {
      const participants = await this.rooms.listParticipants(room);
      return participants.map((participant) => ({
        identity: participant.identity,
        sid: participant.sid,
        joinedAtMs:
          Number(participant.joinedAtMs) > 0
            ? Number(participant.joinedAtMs)
            : Number(participant.joinedAt) * 1000,
        metadata: participant.metadata,
      }));
    } catch (error) {
      if (isNotFound(error)) {
        // No room means nobody is connected.
        return [];
      }
      this.logger.warn({ err: error, room }, 'Could not list room participants');
      return null;
    }
  }

  /** Verifies the signature and parses a webhook delivery. */
  receiveWebhook(rawBody: string, authorization: string | undefined): Promise<WebhookEvent> {
    return this.receiver.receive(rawBody, authorization);
  }

  /** Ends a room for everyone (moderator emergency end, or session over). */
  async closeRoom(room: string): Promise<void> {
    try {
      await this.rooms.deleteRoom(room);
    } catch (error) {
      // The room may not exist if nobody joined; closing is best effort.
      this.logger.warn({ err: error, room }, 'Could not close room');
    }
  }

  /** Creates the room ahead of time so the first join is faster. */
  async ensureRoom(room: string, emptyTimeoutSeconds: number): Promise<void> {
    try {
      await this.rooms.createRoom({
        name: room,
        emptyTimeout: emptyTimeoutSeconds,
        maxParticipants: 6,
      });
    } catch (error) {
      this.logger.warn({ err: error, room }, 'Could not pre-create room');
    }
  }
}

function isNotFound(error: unknown): boolean {
  const status = (error as { status?: unknown; code?: unknown } | null)?.status;
  const code = (error as { code?: unknown } | null)?.code;
  return status === 404 || code === 'not_found';
}
