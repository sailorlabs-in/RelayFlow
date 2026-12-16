import { CustomException, type FieldErrorDetail } from '@chat-app/common';
import { ERROR_DEFINITIONS, type ErrorCode } from '@chat-app/shared-constants';

/**
 * Creates the app's HTTP errors from the shared error catalog, so every
 * response carries a stable `errorCode`. Throw these instead of Nest's
 * built-in exceptions:
 *
 *   throw CustomExceptionFactory.create(ErrorCodes.GROUP_NOT_FOUND);
 *   throw CustomExceptionFactory.create(ErrorCodes.FIELD_REQUIRED, 'Title is required');
 */
export class CustomExceptionFactory {
  static create(
    code: ErrorCode,
    message?: string,
    statusCode?: number,
    errors?: FieldErrorDetail[],
  ): CustomException {
    const definition = ERROR_DEFINITIONS[code];
    return new CustomException(
      code,
      message ?? definition.message,
      statusCode ?? definition.statusCode,
      errors,
    );
  }
}
