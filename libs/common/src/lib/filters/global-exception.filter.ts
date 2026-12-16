import { randomUUID } from 'crypto';

import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import {
  CustomException,
  type FieldErrorDetail,
} from '../exceptions/custom-exception';

/**
 * Codes for errors that carry no code of their own (framework exceptions,
 * plain HttpExceptions, body-parser errors). They match the generic codes of
 * the shared catalog (@chat-app/shared-constants ErrorCodes), which this lib
 * cannot import.
 */
const GENERIC_CODES = {
  BAD_REQUEST: 'common.bad-request',
  INVALID_JSON: 'common.invalid-json',
  UNAUTHORIZED: 'auth.unauthorized',
  FORBIDDEN: 'common.forbidden',
  NOT_FOUND: 'common.not-found',
  CONFLICT: 'common.conflict',
  PAYLOAD_TOO_LARGE: 'common.payload-too-large',
  TOO_MANY_REQUESTS: 'common.too-many-requests',
  INTERNAL_SERVER_ERROR: 'common.internal-server-error',
  SERVICE_UNAVAILABLE: 'common.service-unavailable',
} as const;

const CODE_BY_STATUS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: GENERIC_CODES.BAD_REQUEST,
  [HttpStatus.UNAUTHORIZED]: GENERIC_CODES.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: GENERIC_CODES.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: GENERIC_CODES.NOT_FOUND,
  [HttpStatus.CONFLICT]: GENERIC_CODES.CONFLICT,
  [HttpStatus.PAYLOAD_TOO_LARGE]: GENERIC_CODES.PAYLOAD_TOO_LARGE,
  [HttpStatus.TOO_MANY_REQUESTS]: GENERIC_CODES.TOO_MANY_REQUESTS,
  [HttpStatus.SERVICE_UNAVAILABLE]: GENERIC_CODES.SERVICE_UNAVAILABLE,
};

const INTERNAL_ERROR_MESSAGE = 'An internal server error occurred.';
const TOO_MANY_REQUESTS_MESSAGE = 'Too many requests. Please slow down.';

interface ResolvedError {
  statusCode: number;
  errorCode: string;
  message: string;
  errors?: FieldErrorDetail[];
}

/** Errors raised by body-parser before a route runs (bad JSON, huge body). */
interface BodyParserError {
  type: string;
  status: number;
}

const isBodyParserError = (e: unknown): e is BodyParserError =>
  typeof e === 'object' &&
  e !== null &&
  typeof (e as BodyParserError).type === 'string' &&
  typeof (e as BodyParserError).status === 'number';

/**
 * Turns every HTTP error into one body shape:
 *
 * { success: false, statusCode, errorCode, message, errors?, path, timestamp, correlationId }
 *
 * - errorCode is always a stable code: CustomException's own, or a generic
 *   code derived from the status for framework exceptions.
 * - 5xx messages are never leaked unless they come from a CustomException
 *   (the app's own text); the full error is logged with the correlationId.
 * - correlationId is the request's x-request-id, also sent as a header, so a
 *   client report can be matched to the server log line.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      return;
    }
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const correlationId =
      (request.headers['x-request-id'] as string | undefined) || randomUUID();

    const resolved = this.resolve(exception);
    this.log(exception, resolved, request, correlationId);

    if (!response.headersSent) {
      response.setHeader('x-request-id', correlationId);
    }
    response.status(resolved.statusCode).json({
      success: false,
      statusCode: resolved.statusCode,
      errorCode: resolved.errorCode,
      message: resolved.message,
      ...(resolved.errors?.length ? { errors: resolved.errors } : {}),
      path: request.originalUrl || request.url,
      timestamp: new Date().toISOString(),
      correlationId,
    });
  }

  private resolve(exception: unknown): ResolvedError {
    if (exception instanceof CustomException) {
      return {
        statusCode: exception.getStatus(),
        errorCode: exception.code,
        message: exception.message,
        errors: exception.errors,
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      if (statusCode >= 500) {
        return this.internal(statusCode);
      }
      return {
        statusCode,
        errorCode: CODE_BY_STATUS[statusCode] ?? GENERIC_CODES.BAD_REQUEST,
        message:
          statusCode === HttpStatus.TOO_MANY_REQUESTS
            ? TOO_MANY_REQUESTS_MESSAGE
            : this.messageOf(exception),
      };
    }

    if (isBodyParserError(exception) && exception.status < 500) {
      if (exception.type === 'entity.parse.failed') {
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          errorCode: GENERIC_CODES.INVALID_JSON,
          message: 'Request body is not valid JSON',
        };
      }
      if (exception.type === 'entity.too.large') {
        return {
          statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
          errorCode: GENERIC_CODES.PAYLOAD_TOO_LARGE,
          message: 'Request body is too large',
        };
      }
      return {
        statusCode: exception.status,
        errorCode:
          CODE_BY_STATUS[exception.status] ?? GENERIC_CODES.BAD_REQUEST,
        message: 'Bad request',
      };
    }

    return this.internal(HttpStatus.INTERNAL_SERVER_ERROR);
  }

  private internal(statusCode: number): ResolvedError {
    return {
      statusCode,
      errorCode:
        statusCode === HttpStatus.SERVICE_UNAVAILABLE
          ? GENERIC_CODES.SERVICE_UNAVAILABLE
          : GENERIC_CODES.INTERNAL_SERVER_ERROR,
      message: INTERNAL_ERROR_MESSAGE,
    };
  }

  /** Nest exceptions may carry a string, or { message: string | string[] }. */
  private messageOf(exception: HttpException): string {
    const body = exception.getResponse();
    if (typeof body === 'string') {
      return body;
    }
    const message = (body as { message?: unknown }).message;
    if (Array.isArray(message)) {
      return message.join('; ');
    }
    return typeof message === 'string' ? message : exception.message;
  }

  private log(
    exception: unknown,
    resolved: ResolvedError,
    request: Request,
    correlationId: string,
  ): void {
    const where = `${request.method} ${request.originalUrl || request.url}`;
    if (resolved.statusCode >= 500) {
      this.logger.error(
        `[${correlationId}] ${resolved.statusCode} ${resolved.errorCode} at ${where}: ${
          exception instanceof Error ? exception.message : String(exception)
        }`,
        exception instanceof Error ? exception.stack : undefined,
      );
      return;
    }
    this.logger.debug(
      `[${correlationId}] ${resolved.statusCode} ${resolved.errorCode} at ${where}: ${resolved.message}`,
    );
  }
}
