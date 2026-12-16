import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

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
      throw new UnauthorizedException('❌ Not authenticated');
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
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('❌ Invalid or expired token');
    }
  }
}
