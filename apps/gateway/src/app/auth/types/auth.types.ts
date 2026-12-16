import type { User } from '@chat-app/database';

import type {
  AUTH_TOKEN_TYPE,
  REFRESH_ROTATION,
} from '../constants/auth.constants';

export type AuthTokenType =
  (typeof AUTH_TOKEN_TYPE)[keyof typeof AUTH_TOKEN_TYPE];

export type RefreshRotation =
  (typeof REFRESH_ROTATION)[keyof typeof REFRESH_ROTATION];

export interface AuthJwtPayload {
  sub: string;
  email: string;
  deviceId: string;
  tokenType: AuthTokenType;
  /** Refresh tokens only: the "Keep me signed in" choice made at login. */
  keepMeSignedIn?: boolean;
  exp: number;
}

/** Where and how a sign-in happens; the tail of every sign-in call. */
export interface SessionContext {
  deviceId?: string;
  userAgent?: string;
  ip?: string;
  /** Long session (persistent cookies) instead of a short-term one. */
  keepMeSignedIn: boolean;
}

/** What guards attach to request.user / socket.data. */
export interface AuthenticatedUser {
  userId: string;
  email: string;
  deviceId: string;
}

export interface SessionTokens {
  /**
   * "Keep me signed in": cookies get an explicit expiry and survive a browser
   * restart. Otherwise they are browser-session cookies.
   */
  persistent: boolean;
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken?: string;
  refreshTokenExpiresIn?: number;
}

/** Result of a step that may end with a signed-in session. */
export interface AuthResult {
  user?: User;
  session?: SessionTokens;
  requiresVerification?: boolean;
  requires2FA?: boolean;
  userId?: string;
  email?: string;
}
