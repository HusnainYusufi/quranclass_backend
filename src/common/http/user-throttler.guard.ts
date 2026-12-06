import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../auth/decorators.js';

/**
 * Rate limits per logged-in user, falling back to the client IP for public
 * routes. Many Pakistani mobile users share one carrier IP (CGNAT), so
 * IP-only limits would throttle unrelated people together. Runs after the
 * auth guard, which sets `request.actor`.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(request: Record<string, unknown>): Promise<string> {
    const actor = (request as unknown as AuthenticatedRequest).actor;
    if (actor) {
      return Promise.resolve(`user:${actor.userId}`);
    }
    return Promise.resolve(`ip:${String((request as { ip?: string }).ip ?? 'unknown')}`);
  }
}
