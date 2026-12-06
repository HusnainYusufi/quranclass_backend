import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessToken,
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
}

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
              TrackSource.SCREEN_SHARE,
            ],
            canUpdateOwnMetadata: false,
          };
    token.addGrant(grant);
    return token.toJwt();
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
