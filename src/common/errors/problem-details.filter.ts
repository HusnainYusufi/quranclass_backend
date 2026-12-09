import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import type { Request, Response } from 'express';
import { redactSecretPaths } from '../http/redact-url.js';
import { toProblemDetails } from './problem-details.js';

/**
 * The only place errors become HTTP responses. Every error leaves as
 * `application/problem+json`; stack traces and internal messages never do.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const problem = { ...toProblemDetails(exception), instance: request.originalUrl };

    if (problem.status >= 500) {
      // Only unexpected failures go to Sentry; 4xx problems are the API working as designed.
      Sentry.captureException(exception, { tags: { problem: problem.code } });
      this.logger.error(
        { err: exception, problem: { ...problem, instance: redactSecretPaths(problem.instance) } },
        'Request failed',
      );
    }
    if (response.headersSent) {
      return;
    }
    response.status(problem.status).type('application/problem+json').json(problem);
  }
}
