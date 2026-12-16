import { User } from '@chat-app/database';
import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiCookieAuth,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import {
  AUTH_COOKIES,
  AUTH_REFRESH_COOKIE_PATH,
  AUTH_ROUTE,
} from '../../auth/constants/auth.constants';
import { AuthCookieService } from '../../auth/services/auth-cookie.service';
import { AuthService } from '../../auth/services/auth.service';
import type { AuthResult, SessionContext } from '../../auth/types/auth.types';
import { ENCRYPTED_PASSWORD_STEPS } from '../../crypto/constants/crypto.constants';
import { RealtimeGateway } from '../../realtime/gateways/realtime.gateway';

const SESSION_COOKIES_DESCRIPTION = `On success the access token (${AUTH_COOKIES.ACCESS_TOKEN}, path /) and refresh token (${AUTH_COOKIES.REFRESH_TOKEN}, path ${AUTH_REFRESH_COOKIE_PATH}) are set as signed httpOnly cookies. Tokens are never returned in the body. With keepMeSignedIn the session lasts JWT_REFRESH_EXPIRATION and the cookies survive a browser restart; without it the session is short-term (JWT_REFRESH_EXPIRATION_SHORT_TERM) and the cookies end with the browser.`;

const KEEP_ME_SIGNED_IN_PROPERTY = {
  type: 'boolean',
  example: false,
  description:
    'Long session with persistent cookies instead of a short-term one. Default false.',
} as const;

const clientIp = (req: Request): string =>
  req.headers['x-forwarded-for']?.toString().split(',')[0].trim() ||
  req.ip ||
  'Unknown';

const sessionContext = (
  req: Request,
  deviceId: string | undefined,
  keepMeSignedIn: unknown,
): SessionContext => ({
  deviceId,
  userAgent: req.headers['user-agent'] || 'Unknown',
  ip: clientIp(req),
  keepMeSignedIn: keepMeSignedIn === true || keepMeSignedIn === 'true',
});

@ApiTags('Authentication')
@Controller(AUTH_ROUTE)
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cookieService: AuthCookieService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  /** Moves session tokens from the service result into cookies. */
  private respond(
    res: Response,
    result: AuthResult,
  ): Omit<AuthResult, 'session'> {
    const { session, ...body } = result;
    if (session) {
      this.cookieService.setSessionCookies(res, session);
    }
    return body;
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('register')
  @ApiOperation({
    summary: 'Register a new user profile',
    description: ENCRYPTED_PASSWORD_STEPS,
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password', 'username'],
      properties: {
        email: { type: 'string', example: 'user@example.com' },
        password: {
          type: 'string',
          description: 'RSA-OAEP (SHA-256) ciphertext, base64',
        },
        username: { type: 'string', example: 'umang' },
        displayName: { type: 'string', example: 'Umang' },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'User successfully registered.',
    type: User,
  })
  @ApiResponse({ status: 400, description: 'Invalid input payload.' })
  @ApiResponse({
    status: 409,
    description: 'Email/Username is already registered.',
  })
  async register(
    @Body('email') email: string,
    @Body('password') password: string,
    @Body('username') username: string,
    @Body('displayName') displayName?: string,
  ): Promise<User> {
    return this.authService.register(email, password, displayName, username);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Authenticate credentials and start a cookie session, or return verification check status',
    description: `${ENCRYPTED_PASSWORD_STEPS} ${SESSION_COOKIES_DESCRIPTION}`,
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', example: 'user@example.com' },
        password: {
          type: 'string',
          description: 'RSA-OAEP (SHA-256) ciphertext, base64',
        },
        deviceId: { type: 'string', example: 'client-device-uuid-1234' },
        keepMeSignedIn: KEEP_ME_SIGNED_IN_PROPERTY,
      },
    },
  })
  @ApiResponse({
    status: 200,
    description:
      'User successfully authenticated or checkpoint triggers (requiresVerification / requires2FA).',
  })
  @ApiResponse({ status: 401, description: 'Invalid email or password.' })
  async login(
    @Body('email') email: string,
    @Body('password') password: string,
    @Body('deviceId') deviceId: string | undefined,
    @Body('keepMeSignedIn') keepMeSignedIn: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Omit<AuthResult, 'session'>> {
    const result = await this.authService.login(
      email,
      password,
      sessionContext(req, deviceId, keepMeSignedIn),
    );
    return this.respond(res, result);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify account email with OTP code' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'otp'],
      properties: {
        email: { type: 'string', example: 'user@example.com' },
        otp: { type: 'string', example: '123456' },
        deviceId: { type: 'string', example: 'client-device-uuid-1234' },
        keepMeSignedIn: KEEP_ME_SIGNED_IN_PROPERTY,
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: `Email verified successfully. ${SESSION_COOKIES_DESCRIPTION}`,
  })
  @ApiResponse({ status: 400, description: 'Invalid or expired OTP.' })
  async verifyEmail(
    @Body('email') email: string,
    @Body('otp') otp: string,
    @Body('deviceId') deviceId: string | undefined,
    @Body('keepMeSignedIn') keepMeSignedIn: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Omit<AuthResult, 'session'>> {
    const result = await this.authService.verifyEmail(
      email,
      otp,
      sessionContext(req, deviceId, keepMeSignedIn),
    );
    return this.respond(res, result);
  }

  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Resend email verification OTP' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email'],
      properties: {
        email: { type: 'string', example: 'user@example.com' },
      },
    },
  })
  async resendVerification(@Body('email') email: string): Promise<any> {
    return this.authService.resendVerification(email);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('verify-2fa')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify 2FA login OTP',
    description: SESSION_COOKIES_DESCRIPTION,
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['userId', 'otp'],
      properties: {
        userId: { type: 'string', example: 'user-uuid-1234' },
        otp: { type: 'string', example: '123456' },
        deviceId: { type: 'string', example: 'client-device-uuid-1234' },
        rememberDevice: { type: 'boolean', example: true },
        keepMeSignedIn: KEEP_ME_SIGNED_IN_PROPERTY,
      },
    },
  })
  async verify2Fa(
    @Body('userId') userId: string,
    @Body('otp') otp: string,
    @Body('deviceId') deviceId: string | undefined,
    @Body('rememberDevice') rememberDevice: boolean | undefined,
    @Body('keepMeSignedIn') keepMeSignedIn: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Omit<AuthResult, 'session'>> {
    const result = await this.authService.verify2Fa(
      userId,
      otp,
      rememberDevice,
      sessionContext(req, deviceId, keepMeSignedIn),
    );
    return this.respond(res, result);
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth(AUTH_COOKIES.REFRESH_TOKEN)
  @ApiOperation({
    summary: 'Rotate the refresh token and issue a new access token',
    description:
      'Reads the refresh cookie and sets fresh session cookies. Each refresh token works once; presenting a used one revokes the session.',
  })
  @ApiResponse({ status: 200, description: 'Session refreshed.' })
  @ApiResponse({
    status: 401,
    description: 'Missing, expired or revoked session.',
  })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ success: boolean }> {
    try {
      const session = await this.authService.refresh(
        this.cookieService.getRefreshToken(req),
      );
      this.cookieService.setSessionCookies(res, session);
      return { success: true };
    } catch (error) {
      this.cookieService.clearSessionCookies(res);
      throw error;
    }
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth(AUTH_COOKIES.ACCESS_TOKEN)
  @ApiOperation({
    summary: 'End this device session',
    description:
      'Revokes the device session (refresh token and device entry), disconnects its sockets and clears the auth cookies. Always succeeds.',
  })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ success: boolean }> {
    const ended = await this.authService.logout(
      this.cookieService.getAccessToken(req),
      this.cookieService.getRefreshToken(req),
    );
    if (ended) {
      await this.realtimeGateway
        .disconnectDevice(ended.userId, ended.deviceId)
        .catch(() => undefined);
    }
    this.cookieService.clearSessionCookies(res);
    return { success: true };
  }

  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset link' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email'],
      properties: {
        email: { type: 'string', example: 'user@example.com' },
      },
    },
  })
  async forgotPassword(@Body('email') email: string): Promise<any> {
    return this.authService.forgotPassword(email);
  }

  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reset account password with token',
    description: ENCRYPTED_PASSWORD_STEPS,
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['token', 'password'],
      properties: {
        token: { type: 'string', example: 'token-string' },
        password: {
          type: 'string',
          description: 'RSA-OAEP (SHA-256) ciphertext, base64',
        },
      },
    },
  })
  async resetPassword(
    @Body('token') token: string,
    @Body('password') password: string,
  ): Promise<any> {
    return this.authService.resetPassword(token, password);
  }
}
