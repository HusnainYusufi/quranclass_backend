import { HttpException, NotFoundException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { describe, expect, it } from 'vitest';
import { NotFoundError } from './domain-error.js';
import { toProblemDetails } from './problem-details.js';

describe('toProblemDetails', () => {
  it('maps the throttler exception to too-many-requests', () => {
    expect(toProblemDetails(new ThrottlerException())).toEqual({
      type: 'urn:quranclass:problem:too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      code: 'too-many-requests',
      detail: 'Too many requests. Wait a moment and try again.',
    });
  });

  it('maps any other 429 the same way', () => {
    expect(toProblemDetails(new HttpException('slow down', 429))).toMatchObject({
      status: 429,
      code: 'too-many-requests',
    });
  });

  it('keeps domain error codes', () => {
    expect(toProblemDetails(new NotFoundError('role-not-found', 'Nope.'))).toMatchObject({
      status: 404,
      code: 'role-not-found',
      detail: 'Nope.',
    });
  });

  it('passes other Nest HTTP exceptions through without a code', () => {
    const problem = toProblemDetails(new NotFoundException('Cannot GET /x'));
    expect(problem).toMatchObject({ status: 404, type: 'about:blank' });
    expect(problem.code).toBeUndefined();
  });

  it('hides unexpected errors', () => {
    expect(toProblemDetails(new Error('db password wrong'))).toMatchObject({
      status: 500,
      code: 'internal-error',
      detail: 'An unexpected error occurred.',
    });
  });
});
