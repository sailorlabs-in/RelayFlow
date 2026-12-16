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
  exp: number;
}

/** What guards attach to request.user / socket.data. */
export interface AuthenticatedUser {
  userId: string;
  email: string;
  deviceId: string;
}

export interface SessionTokens {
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
