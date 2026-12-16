import { CustomException } from '@chat-app/common';
import { ErrorCodes } from '@chat-app/shared-constants';
import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import { AuthCookieService } from '../services/auth-cookie.service';
import { AuthService } from '../services/auth.service';

/** Authenticates REST calls from the signed access-token cookie. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly cookieService: AuthCookieService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: unknown }>();
    const token = this.cookieService.getAccessToken(request);
    if (!token) {
      throw CustomExceptionFactory.create(ErrorCodes.NOT_AUTHENTICATED);
    }

    try {
      request.user = await this.authService.validateTokenAndSession(
        token,
        request.headers['x-device-id'] as string,
        request.headers['user-agent'] as string,
        request.ip,
      ); // { userId, email, deviceId }
      return true;
    } catch (error) {
      // Keep specific session errors (revoked, missing device); anything
      // else (e.g. the user no longer exists) is an invalid token.
      if (
        error instanceof CustomException &&
        error.getStatus() === HttpStatus.UNAUTHORIZED
      ) {
        throw error;
      }
      throw CustomExceptionFactory.create(ErrorCodes.INVALID_ACCESS_TOKEN);
    }
  }
}
