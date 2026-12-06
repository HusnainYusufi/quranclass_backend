import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { createHash } from 'node:crypto';
import { from, lastValueFrom, type Observable } from 'rxjs';
import type { Prisma } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infrastructure/prisma/prisma-errors.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { AuthenticatedRequest } from '../auth/decorators.js';
import { ConflictError, InvalidInputError } from '../errors/domain-error.js';

const IDEMPOTENT = 'http:idempotent';
const KEY_PATTERN = /^[\w-]{8,128}$/;
const TTL_MS = 24 * 60 * 60 * 1000;

/**
 * The route requires an `Idempotency-Key` header (PRD §27). A retry with the
 * same key and body gets the stored response instead of a second booking,
 * payment or withdrawal.
 */
export const Idempotent = () => SetMetadata(IDEMPOTENT, true);

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.reflector.get<boolean>(IDEMPOTENT, context.getHandler())) {
      return next.handle();
    }
    return from(this.handle(context, next));
  }

  private async handle(context: ExecutionContext, next: CallHandler): Promise<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    const key = request.header('idempotency-key');
    if (!key || !KEY_PATTERN.test(key)) {
      throw new InvalidInputError(
        'idempotency-key-required',
        'Send an Idempotency-Key header (8–128 letters, digits, dashes) with this request.',
      );
    }
    const actorId = request.actor?.userId;
    if (!actorId) {
      return lastValueFrom(next.handle());
    }
    const route = `${request.method} ${request.route?.path ?? request.path}`;
    const requestHash = createHash('sha256')
      .update(route)
      .update(JSON.stringify(request.body ?? null))
      .update(JSON.stringify(request.params ?? {}))
      .digest('hex');

    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { actorId_key: { actorId, key } },
    });
    if (existing && existing.expiresAt > new Date()) {
      return this.replay(existing, requestHash, response);
    }
    if (existing) {
      await this.prisma.idempotencyKey.deleteMany({ where: { actorId, key } });
    }
    try {
      await this.prisma.idempotencyKey.create({
        data: { actorId, key, route, requestHash, expiresAt: new Date(Date.now() + TTL_MS) },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          'request-in-progress',
          'A request with this Idempotency-Key is still being processed.',
        );
      }
      throw error;
    }

    try {
      const body = await lastValueFrom(next.handle());
      await this.prisma.idempotencyKey.update({
        where: { actorId_key: { actorId, key } },
        data: {
          responseStatus: response.statusCode,
          responseBody: (body ?? null) as Prisma.InputJsonValue,
        },
      });
      return body;
    } catch (error) {
      // Failed requests are not stored, so the client can fix and retry with the same key.
      await this.prisma.idempotencyKey.deleteMany({ where: { actorId, key } });
      throw error;
    }
  }

  private replay(
    stored: { requestHash: string; responseStatus: number | null; responseBody: unknown },
    requestHash: string,
    response: Response,
  ): unknown {
    if (stored.requestHash !== requestHash) {
      throw new InvalidInputError(
        'idempotency-key-reused',
        'This Idempotency-Key was used for a different request.',
      );
    }
    if (stored.responseStatus === null) {
      throw new ConflictError(
        'request-in-progress',
        'A request with this Idempotency-Key is still being processed.',
      );
    }
    response.status(stored.responseStatus);
    response.setHeader('idempotent-replay', 'true');
    return stored.responseBody;
  }
}
