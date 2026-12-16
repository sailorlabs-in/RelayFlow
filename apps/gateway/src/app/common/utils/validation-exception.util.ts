import type { FieldErrorDetail } from '@chat-app/common';
import { ErrorCodes } from '@chat-app/shared-constants';
import type { ValidationError } from '@nestjs/common';

import { CustomExceptionFactory } from '../exceptions/custom-exception.factory';

/** Flattens nested class-validator errors into `field.path` entries. */
const flatten = (
  errors: ValidationError[],
  parent?: string,
): FieldErrorDetail[] =>
  errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) => ({
      field,
      message,
    }));
    return [...own, ...flatten(error.children ?? [], field)];
  });

/** ValidationPipe exceptionFactory: a `common.validation-error` with field details. */
export const validationExceptionFactory = (errors: ValidationError[]) => {
  const details = flatten(errors);
  return CustomExceptionFactory.create(
    ErrorCodes.VALIDATION_ERROR,
    details[0]?.message ?? undefined,
    undefined,
    details,
  );
};
