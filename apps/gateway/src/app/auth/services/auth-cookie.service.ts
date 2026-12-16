import { authConfig } from '@chat-app/config';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { signedCookie } from 'cookie-parser';
import { createHmac } from 'crypto';
import type { CookieOptions, Request, Response } from 'express';

import {
  AUTH_COOKIES,
  AUTH_REFRESH_COOKIE_PATH,
  SIGNED_COOKIE_PREFIX,
} from '../constants/auth.constants';
import type { SessionTokens } from '../types/auth.types';

/**
 * Sets, reads and clears the signed httpOnly auth cookies. Tokens never
 * reach JavaScript in the browser and are never returned in JSON bodies.
 *
 * Cookie policy (both cookies):
 * - HttpOnly, signed, Priority=High
 * - Secure from COOKIE_SECURE, SameSite from COOKIE_SAME_SITE (default Lax),
 *   Domain from COOKIE_DOMAIN (default: host-only)
 * - access (rf_at): Path=/, lives as long as the short-lived access token
 * - refresh (rf_rt): Path=/api/auth, lives as long as the session
 * - "Keep me signed in": Max-Age + Expires match the token lifetimes.
 *   Short-term session: no Max-Age/Expires, so the browser drops both
 *   cookies when it closes (the tokens still expire server-side).
 */
@Injectable()
export class AuthCookieService {
  private readonly commonOptions: CookieOptions;

  constructor(
    @Inject(authConfig.KEY)
    private readonly config: ConfigType<typeof authConfig>,
  ) {
    this.commonOptions = {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: config.cookieSameSite,
      priority: 'high',
      ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
    };
  }

  setSessionCookies(res: Response, tokens: SessionTokens): void {
    res.cookie(
      AUTH_COOKIES.ACCESS_TOKEN,
      this.sign(tokens.accessToken),
      this.buildOptions('/', tokens.accessTokenExpiresIn, tokens.persistent),
    );
    if (tokens.refreshToken && tokens.refreshTokenExpiresIn) {
      res.cookie(
        AUTH_COOKIES.REFRESH_TOKEN,
        this.sign(tokens.refreshToken),
        this.buildOptions(
          AUTH_REFRESH_COOKIE_PATH,
          tokens.refreshTokenExpiresIn,
          tokens.persistent,
        ),
      );
    }
  }

  clearSessionCookies(res: Response): void {
    res.clearCookie(AUTH_COOKIES.ACCESS_TOKEN, {
      ...this.commonOptions,
      path: '/',
    });
    res.clearCookie(AUTH_COOKIES.REFRESH_TOKEN, {
      ...this.commonOptions,
      path: AUTH_REFRESH_COOKIE_PATH,
    });
  }

  getAccessToken(req: Request): string | undefined {
    return this.readFromHeader(req.headers?.cookie, AUTH_COOKIES.ACCESS_TOKEN);
  }

  getRefreshToken(req: Request): string | undefined {
    return this.readFromHeader(req.headers?.cookie, AUTH_COOKIES.REFRESH_TOKEN);
  }

  /** Reads the access token from a raw Cookie header (Socket.IO handshake). */
  getAccessTokenFromHeader(cookieHeader: unknown): string | undefined {
    return this.readFromHeader(cookieHeader, AUTH_COOKIES.ACCESS_TOKEN);
  }

  private buildOptions(
    path: string,
    maxAgeSeconds: number,
    persistent: boolean,
  ): CookieOptions {
    if (!persistent) {
      return { ...this.commonOptions, path };
    }
    const maxAge = maxAgeSeconds * 1000;
    return {
      ...this.commonOptions,
      path,
      maxAge,
      expires: new Date(Date.now() + maxAge),
    };
  }

  /** Same format as cookie-parser / cookie-signature: "s:<value>.<hmac>". */
  private sign(value: string): string {
    const signature = createHmac('sha256', this.config.cookieSecret)
      .update(value)
      .digest('base64')
      .replace(/=+$/, '');
    return `${SIGNED_COOKIE_PREFIX}${value}.${signature}`;
  }

  private readFromHeader(header: unknown, name: string): string | undefined {
    if (typeof header !== 'string') {
      return undefined;
    }
    for (const part of header.split(';')) {
      const eq = part.indexOf('=');
      if (eq <= 0 || part.slice(0, eq).trim() !== name) {
        continue;
      }
      const value = this.decode(part.slice(eq + 1).trim());
      if (!value.startsWith(SIGNED_COOKIE_PREFIX)) {
        continue;
      }
      const unsigned = signedCookie(value, this.config.cookieSecret);
      if (typeof unsigned === 'string' && unsigned) {
        return unsigned;
      }
    }
    return undefined;
  }

  private decode(value: string): string {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
}
