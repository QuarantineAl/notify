import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { errorText } from './error-text.js';
import { NotifyError, type NotifyErrorKind } from './notify-error.js';

const STATUS: Record<NotifyErrorKind, number> = {
  'wrong-value': HttpStatus.BAD_REQUEST,
  invalid: HttpStatus.UNPROCESSABLE_ENTITY,
  forbidden: HttpStatus.FORBIDDEN,
  'not-found': HttpStatus.NOT_FOUND,
  // notify-client tries again after this one, and gives up after the others.
  'not-yet': HttpStatus.SERVICE_UNAVAILABLE,
};

// The one place an error becomes an answer (ERR-02). Every answer has a
// `code`; unknown errors become a 500 with no detail (ERR-04, ERR-10).
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    // A stream that already started can't take a JSON answer.
    if (response.headersSent) {
      this.logger.error(errorText(error, 'stack'));
      response.end();
      return;
    }
    if (error instanceof NotifyError) {
      const status = STATUS[error.kind];
      response.status(status).json({
        statusCode: status,
        code: error.code,
        message: error.message,
        ...(error.errors.length ? { errors: error.errors } : {}),
      });
      return;
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const body = error.getResponse();
      const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
      response.status(status).json({
        statusCode: status,
        code: typeof fields.code === 'string' ? fields.code : codeFor(status),
        message: typeof fields.message === 'string' ? fields.message : error.message,
        ...(Array.isArray(fields.errors) ? { errors: fields.errors } : {}),
      });
      return;
    }
    this.logger.error(errorText(error, 'stack'));
    response
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ statusCode: 500, code: 'internal-error', message: 'Something went wrong' });
  }
}

function codeFor(status: number): string {
  switch (status) {
    case 400:
      return 'invalid-request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not-found';
    case 413:
      return 'too-large';
    default:
      return status >= 500 ? 'internal-error' : 'request-refused';
  }
}
