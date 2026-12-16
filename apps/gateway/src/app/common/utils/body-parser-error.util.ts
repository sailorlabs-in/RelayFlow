import { ErrorCodes } from '@chat-app/shared-constants';
import type { ErrorRequestHandler } from 'express';

import { CustomExceptionFactory } from '../exceptions/custom-exception.factory';

/**
 * Maps body-parser failures to catalog errors. Without it Nest turns invalid
 * JSON into a plain 400 carrying the parser's raw message.
 */
export const bodyParserErrorHandler: ErrorRequestHandler = (
  err,
  _req,
  _res,
  next,
) => {
  switch ((err as { type?: string } | undefined)?.type) {
    case 'entity.parse.failed':
      return next(CustomExceptionFactory.create(ErrorCodes.INVALID_JSON));
    case 'entity.too.large':
      return next(CustomExceptionFactory.create(ErrorCodes.PAYLOAD_TOO_LARGE));
    default:
      return next(err);
  }
};
