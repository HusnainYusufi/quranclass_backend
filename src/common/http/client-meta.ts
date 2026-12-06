import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { isIP } from 'node:net';

/** Where a request came from, stored with consents and audit rows. */
export interface ClientMeta {
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
}

/** Client IP (behind the trusted proxy) and user agent of the current request. */
export const CurrentClient = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ClientMeta => {
    const request = context.switchToHttp().getRequest<Request>();
    const ip = request.ip?.replace(/^::ffff:/, '') ?? null;
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: ip && isIP(ip) ? ip : null,
      userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 500) : null,
    };
  },
);
