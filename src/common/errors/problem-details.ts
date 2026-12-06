import { HttpException } from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import { Prisma } from '../../generated/prisma/client.js';
import { DomainError, type DomainErrorKind } from './domain-error.js';
import { RequestValidationError, type ValidationIssue } from './request-validation.error.js';

/** RFC 9457 problem details, plus `code` and `errors` extension members. */
export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail?: string;
  readonly instance?: string;
  /** Stable, machine-readable error code. */
  readonly code?: string;
  /** Present on validation failures: one entry per invalid value. */
  readonly errors?: readonly ValidationIssue[];
  readonly [extension: string]: unknown;
}

const STATUS_BY_KIND: Readonly<Record<DomainErrorKind, number>> = {
  invalid_input: 400,
  not_found: 404,
  conflict: 409,
  forbidden: 403,
  invalid_state: 409,
  gone: 410,
  too_many_requests: 429,
  unavailable: 503,
};

/** Keys of a Nest HttpException body that are replaced by problem fields. */
const RESERVED_KEYS = new Set([
  'statusCode',
  'message',
  'error',
  'status',
  'type',
  'title',
  'detail',
  'instance',
]);

/** Maps any thrown value to the problem details sent to the client. */
export function toProblemDetails(error: unknown): ProblemDetails {
  if (error instanceof RequestValidationError) {
    return problem(400, {
      code: 'validation-failed',
      detail: error.message,
      errors: error.issues,
    });
  }

  if (error instanceof DomainError) {
    return problem(STATUS_BY_KIND[error.kind], {
      code: error.code,
      detail: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return problem(409, {
        code: 'already-exists',
        detail: 'A record with the same unique value already exists.',
      });
    }
    if (error.code === 'P2025') {
      return problem(404, { code: 'not-found', detail: 'The record does not exist.' });
    }
  }

  // Rate limits (ThrottlerException and any other 429) get a stable code; the
  // throttler's own message names the library and is not meant for clients.
  if (error instanceof HttpException && error.getStatus() === 429) {
    return problem(429, {
      code: 'too-many-requests',
      detail: 'Too many requests. Wait a moment and try again.',
    });
  }

  if (error instanceof HttpException) {
    return problem(error.getStatus(), {
      detail: error.message,
      ...extensionsOf(error.getResponse()),
    });
  }

  return problem(500, { code: 'internal-error', detail: 'An unexpected error occurred.' });
}

/** Everything but type, title and status, which problem() derives. */
interface ProblemFields {
  readonly code?: string;
  readonly detail?: string;
  readonly errors?: readonly ValidationIssue[];
  readonly [extension: string]: unknown;
}

function problem(status: number, fields: ProblemFields): ProblemDetails {
  return {
    type: fields.code ? `urn:quranclass:problem:${fields.code}` : 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    ...fields,
  };
}

function extensionsOf(body: string | object): Record<string, unknown> {
  if (typeof body !== 'object') {
    return {};
  }
  return Object.fromEntries(Object.entries(body).filter(([key]) => !RESERVED_KEYS.has(key)));
}
