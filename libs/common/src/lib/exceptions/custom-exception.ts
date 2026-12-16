import { HttpException, type HttpExceptionOptions } from '@nestjs/common';

/** One invalid input field, as returned in a validation error's `errors`. */
export interface FieldErrorDetail {
  field: string;
  message: string;
}

/**
 * An HTTP error with a stable machine-readable `code`. Apps create these
 * through their error catalog (e.g. CustomExceptionFactory in the gateway);
 * GlobalExceptionFilter turns them into the standard error body.
 */
export class CustomException extends HttpException {
  readonly timestamp = new Date();

  constructor(
    readonly code: string,
    message: string,
    statusCode: number,
    readonly errors?: FieldErrorDetail[],
    options?: HttpExceptionOptions,
  ) {
    super(message, statusCode, options);
  }
}
