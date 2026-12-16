import { authConfig } from '@chat-app/config';
import { User } from '@chat-app/database';
import {
  Inject,
  Injectable,
  UnauthorizedException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';

import { CryptoService } from '../../crypto/services/crypto.service';
import { PasswordHash } from '../../crypto/utils/password-hash.util';
import { UsersService } from '../../users/services/users.service';
import { EmailService } from '../../email/services/email.service';
import {
  AUTH_TOKEN_TYPE,
  INVALID_CREDENTIALS_MESSAGE,
  REFRESH_ROTATION,
} from '../constants/auth.constants';
import type {
  AuthenticatedUser,
  AuthJwtPayload,
  AuthResult,
  SessionContext,
  SessionTokens,
} from '../types/auth.types';
import { AuthSessionService } from './auth-session.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailService,
    private readonly cryptoService: CryptoService,
    private readonly sessionService: AuthSessionService,
    @Inject(authConfig.KEY)
    private readonly config: ConfigType<typeof authConfig>,
  ) {}

  async register(
    email: string,
    encryptedPassword: string,
    displayName?: string,
    username?: string,
  ): Promise<User> {
    const password = this.cryptoService.requirePassword(encryptedPassword);
    const passwordHash = await PasswordHash.hash(password);
    const user = await this.usersService.create(
      email,
      passwordHash,
      displayName,
      username,
    );

    // Generate 6-digit OTP code for verification
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours from now

    // Save OTP to DB
    await this.usersService.updateVerificationOtp(user.id, otp, expiresAt);

    // Send verification email
    try {
      await this.emailService.sendVerificationEmail(
        user.email,
        user.displayName || user.email.split('@')[0],
        otp,
        expiresAt,
      );
    } catch (error) {
      // Log the error but don't fail registration
      console.error('Failed to send verification email on register:', error);
    }

    return user;
  }

  async login(
    email: string,
    encryptedPassword: string,
    context: SessionContext,
  ): Promise<AuthResult> {
    const { deviceId } = context;
    // An undecryptable password is answered exactly like a wrong one.
    const password = this.cryptoService.decryptPassword(encryptedPassword);
    const user = await this.usersService.findByEmailOrUsername(email);
    if (!user || !password) {
      await PasswordHash.verifyDummy(password || '');
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const check = await PasswordHash.verify(password, user.passwordHash);
    if (!check.valid) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }
    if (check.needsRehash) {
      // Upgrade legacy SHA-256 (or outdated Argon2) hashes on a correct login.
      user.passwordHash = await PasswordHash.hash(password);
      await this.usersService.updatePasswordHash(user.id, user.passwordHash);
    }

    // 1) Verify account verification state
    if (!user.isVerified) {
      const isExpired =
        Date.now() - new Date(user.createdAt).getTime() > 24 * 60 * 60 * 1000;
      if (isExpired) {
        // Delete user
        await this.usersService.deleteUser(user.id);
        throw new UnauthorizedException(
          '❌ Account verification expired. The unverified account has been removed. Please sign up again.',
        );
      }

      return {
        requiresVerification: true,
        email: user.email,
      };
    }

    // 2) Verify Two-Factor Authentication state
    if (user.isTwoFactorEnabled) {
      let bypass2FA = false;

      if (user.twoFactorOnlyNewDevice && deviceId) {
        let remembered: string[] = [];
        if (user.rememberedDevices) {
          try {
            remembered = JSON.parse(user.rememberedDevices);
            if (!Array.isArray(remembered)) {
              remembered = [];
            }
          } catch {
            remembered = [];
          }
        }
        if (remembered.includes(deviceId)) {
          bypass2FA = true;
        }
      }

      if (!bypass2FA) {
        // Generate 6-digit OTP code for 2FA
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes from now

        // Save 2FA OTP to DB
        await this.usersService.updateTwoFactorOtp(user.id, otp, expiresAt);

        // Send 2FA email
        try {
          await this.emailService.sendTwoFactorEmail(
            user.email,
            user.displayName || user.email.split('@')[0],
            otp,
          );
        } catch (error) {
          console.error('Failed to send 2FA email on login:', error);
        }

        return {
          requires2FA: true,
          userId: user.id,
          email: user.email,
        };
      }
    }

    // Normal successful login
    return this.startSession(user, context);
  }

  async verifyEmail(
    email: string,
    otp: string,
    context: SessionContext,
  ): Promise<AuthResult> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new NotFoundException('❌ User not found');
    }

    if (user.isVerified) {
      // Already verified, just log them in
      return this.startSession(user, context);
    }

    // Check expiry
    const storedOtp = await this.usersService.getVerificationOtp(user.id);
    if (!storedOtp) {
      // Delete user
      await this.usersService.deleteUser(user.id);
      throw new BadRequestException(
        '❌ Verification code expired. Account has been deleted. Please register again.',
      );
    }

    if (storedOtp !== otp) {
      throw new BadRequestException('❌ Invalid verification code');
    }

    const verifiedUser = await this.usersService.verifyUserEmail(user.id);
    return this.startSession(verifiedUser, context);
  }

  async resendVerification(email: string): Promise<{ success: boolean }> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new NotFoundException('❌ User not found');
    }

    if (user.isVerified) {
      throw new BadRequestException('❌ Email is already verified');
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    await this.usersService.updateVerificationOtp(user.id, otp, expiresAt);

    await this.emailService.sendVerificationEmail(
      user.email,
      user.displayName || user.email.split('@')[0],
      otp,
      expiresAt,
    );

    return { success: true };
  }

  async verify2Fa(
    userId: string,
    otp: string,
    rememberDevice: boolean | undefined,
    context: SessionContext,
  ): Promise<AuthResult> {
    const { deviceId } = context;
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException('❌ User not found');
    }

    // Check expiry
    const storedOtp = await this.usersService.getTwoFactorOtp(user.id);
    if (!storedOtp) {
      throw new BadRequestException(
        '❌ 2FA code expired. Please log in again.',
      );
    }

    if (storedOtp !== otp) {
      throw new BadRequestException('❌ Invalid 2FA code');
    }

    // Clear OTP
    await this.usersService.clearTwoFactorOtp(user.id);

    // Save device if remember is checked
    let updatedUser = user;
    if (rememberDevice && deviceId) {
      updatedUser = await this.usersService.addRememberedDevice(
        user.id,
        deviceId,
      );
    }

    return this.startSession(updatedUser, context);
  }

  async forgotPassword(email: string): Promise<{ success: boolean }> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      // Return success anyway for security reasons (prevents email harvesting)
      return { success: true };
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    await this.usersService.updateResetPasswordToken(user.id, token, expiresAt);

    try {
      await this.emailService.sendResetPasswordEmail(
        user.email,
        user.displayName || user.email.split('@')[0],
        token,
      );
    } catch (error) {
      console.error('Failed to send reset password email:', error);
    }

    return { success: true };
  }

  async resetPassword(
    token: string,
    encryptedPassword: string,
  ): Promise<{ success: boolean }> {
    const password = this.cryptoService.requirePassword(encryptedPassword);
    const user = await this.usersService.findByResetToken(token);
    if (!user) {
      throw new BadRequestException('❌ Invalid or expired reset link');
    }

    const isExpired =
      !user.resetPasswordExpiresAt ||
      new Date() > new Date(user.resetPasswordExpiresAt);
    if (isExpired) {
      throw new BadRequestException(
        '❌ Reset link has expired. Please request a new one.',
      );
    }

    const passwordHash = await PasswordHash.hash(password);
    await this.usersService.resetUserPassword(user.id, passwordHash);

    return { success: true };
  }

  async validateToken(token: string): Promise<AuthenticatedUser> {
    let payload: AuthJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<AuthJwtPayload>(token);
    } catch {
      throw new UnauthorizedException('❌ Invalid or expired token');
    }
    if (payload.tokenType !== AUTH_TOKEN_TYPE.ACCESS) {
      throw new UnauthorizedException('❌ Invalid or expired token');
    }
    return {
      userId: payload.sub,
      email: payload.email,
      deviceId: payload.deviceId,
    };
  }

  /**
   * Exchanges a refresh token for a new session. Refresh tokens are single
   * use: a rotated token presented again (outside a short grace window for
   * parallel tabs) revokes the whole device session.
   */
  async refresh(refreshToken: string | undefined): Promise<SessionTokens> {
    const payload = refreshToken ? this.verifyRefreshToken(refreshToken) : null;
    if (!refreshToken || !payload) {
      throw new UnauthorizedException(
        '❌ Session expired. Please log in again.',
      );
    }

    const user = await this.usersService
      .findById(payload.sub)
      .catch(() => null);
    if (!user || !this.hasDevice(user, payload.deviceId)) {
      await this.sessionService.revoke(payload.sub, payload.deviceId);
      throw new UnauthorizedException('❌ Session has been logged out.');
    }

    // Rotation never extends a session: the new refresh token expires when
    // the one from login would have, and keeps its "Keep me signed in" choice.
    const keepMeSignedIn = payload.keepMeSignedIn === true;
    const sessionRemaining = this.secondsUntil(payload.exp);
    const next = this.signRefreshToken(
      user,
      payload.deviceId,
      keepMeSignedIn,
      sessionRemaining,
    );
    const rotation = await this.sessionService.rotate(
      user.id,
      payload.deviceId,
      refreshToken,
      next.token,
      next.expiresIn,
    );

    if (rotation === REFRESH_ROTATION.REUSED) {
      await this.sessionService.revoke(user.id, payload.deviceId);
      throw new UnauthorizedException('❌ Session has been revoked.');
    }
    if (rotation === REFRESH_ROTATION.MISSING) {
      throw new UnauthorizedException(
        '❌ Session expired. Please log in again.',
      );
    }

    const access = this.signAccessToken(
      user,
      payload.deviceId,
      sessionRemaining,
    );
    if (rotation === REFRESH_ROTATION.GRACE) {
      // Another tab already rotated; the browser holds the new refresh cookie.
      return {
        persistent: keepMeSignedIn,
        accessToken: access.token,
        accessTokenExpiresIn: access.expiresIn,
      };
    }
    return {
      persistent: keepMeSignedIn,
      accessToken: access.token,
      accessTokenExpiresIn: access.expiresIn,
      refreshToken: next.token,
      refreshTokenExpiresIn: next.expiresIn,
    };
  }

  /**
   * Ends the device session named by either cookie (expired tokens are fine)
   * and returns it so callers can also drop its sockets.
   */
  async logout(
    accessToken?: string,
    refreshToken?: string,
  ): Promise<{ userId: string; deviceId: string } | null> {
    const session =
      this.decodeIgnoringExpiry(accessToken, this.config.jwtSecret) ||
      this.decodeIgnoringExpiry(refreshToken, this.config.refreshSecret);
    if (!session?.sub || !session.deviceId) {
      return null;
    }
    await this.sessionService.revoke(session.sub, session.deviceId);
    await this.usersService
      .logoutDevice(session.sub, session.deviceId)
      .catch(() => undefined);
    return { userId: session.sub, deviceId: session.deviceId };
  }

  /**
   * Registers the device and issues an access + refresh token pair. The
   * refresh token's lifetime is the session length: long with "Keep me
   * signed in", short-term otherwise.
   */
  private async startSession(
    user: User,
    { deviceId, userAgent, ip, keepMeSignedIn }: SessionContext,
  ): Promise<AuthResult> {
    const sessionDeviceId = deviceId || crypto.randomUUID();
    const registered = await this.usersService.registerLoggedInDevice(user.id, {
      deviceId: sessionDeviceId,
      userAgent: userAgent || 'Unknown',
      ip: ip || 'Unknown',
    });

    const refresh = this.signRefreshToken(
      user,
      sessionDeviceId,
      keepMeSignedIn,
    );
    const access = this.signAccessToken(
      user,
      sessionDeviceId,
      refresh.expiresIn,
    );
    await this.sessionService.create(
      user.id,
      sessionDeviceId,
      refresh.token,
      refresh.expiresIn,
    );

    return {
      user: registered,
      session: {
        persistent: keepMeSignedIn,
        accessToken: access.token,
        accessTokenExpiresIn: access.expiresIn,
        refreshToken: refresh.token,
        refreshTokenExpiresIn: refresh.expiresIn,
      },
    };
  }

  /**
   * Short-lived access token (JWT_ACCESS_EXPIRATION), never outliving the
   * session it belongs to.
   */
  private signAccessToken(
    user: User,
    deviceId: string,
    sessionRemainingSeconds: number,
  ): { token: string; expiresIn: number } {
    const payload = {
      sub: user.id,
      email: user.email,
      deviceId,
      tokenType: AUTH_TOKEN_TYPE.ACCESS,
    };
    let token = this.jwtService.sign(payload);
    if (this.secondsUntilExpiry(token) > sessionRemainingSeconds) {
      token = this.jwtService.sign(payload, {
        expiresIn: sessionRemainingSeconds,
      });
    }
    return { token, expiresIn: this.secondsUntilExpiry(token) };
  }

  /**
   * At login the lifetime comes from the "Keep me signed in" choice; on
   * rotation the caller passes the time left so the session end is fixed.
   */
  private signRefreshToken(
    user: User,
    deviceId: string,
    keepMeSignedIn: boolean,
    expiresInSeconds?: number,
  ): { token: string; expiresIn: number } {
    const lifetime =
      expiresInSeconds ??
      (keepMeSignedIn
        ? this.config.refreshExpiration
        : this.config.refreshExpirationShortTerm);
    const token = this.jwtService.sign(
      {
        sub: user.id,
        email: user.email,
        deviceId,
        tokenType: AUTH_TOKEN_TYPE.REFRESH,
        keepMeSignedIn,
      },
      {
        secret: this.config.refreshSecret,
        expiresIn: lifetime as any,
        jwtid: crypto.randomUUID(),
      },
    );
    return { token, expiresIn: this.secondsUntilExpiry(token) };
  }

  private verifyRefreshToken(token: string): AuthJwtPayload | null {
    try {
      const payload = this.jwtService.verify<AuthJwtPayload>(token, {
        secret: this.config.refreshSecret,
      });
      return payload.tokenType === AUTH_TOKEN_TYPE.REFRESH && payload.deviceId
        ? payload
        : null;
    } catch {
      return null;
    }
  }

  private decodeIgnoringExpiry(
    token: string | undefined,
    secret: string,
  ): AuthJwtPayload | null {
    if (!token) {
      return null;
    }
    try {
      return this.jwtService.verify<AuthJwtPayload>(token, {
        secret,
        ignoreExpiration: true,
      });
    } catch {
      return null;
    }
  }

  private secondsUntilExpiry(token: string): number {
    const { exp } = this.jwtService.decode(token) as { exp: number };
    return this.secondsUntil(exp);
  }

  private secondsUntil(exp: number): number {
    return Math.max(exp - Math.floor(Date.now() / 1000), 1);
  }

  private hasDevice(user: User, deviceId: string): boolean {
    try {
      const devices = JSON.parse(user.loggedInDevices || '[]');
      return (
        Array.isArray(devices) && devices.some((d) => d.deviceId === deviceId)
      );
    } catch {
      return false;
    }
  }

  async validateTokenAndSession(
    token: string,
    reqDeviceId?: string,
    userAgent?: string,
    ip?: string,
  ): Promise<AuthenticatedUser> {
    const payload = await this.validateToken(token);

    if (!payload.deviceId) {
      throw new UnauthorizedException(
        '❌ Session token is missing device identification. Please log in again.',
      );
    }

    const user = await this.usersService.findById(payload.userId);

    let devices: any[] = [];
    if (user.loggedInDevices) {
      try {
        devices = JSON.parse(user.loggedInDevices);
        if (!Array.isArray(devices)) {
          devices = [];
        }
      } catch {
        devices = [];
      }
    }

    const deviceExists = devices.some((d) => d.deviceId === payload.deviceId);
    if (!deviceExists) {
      throw new UnauthorizedException(
        '❌ Device session has been logged out/revoked',
      );
    }

    // Update last active time and IP/UA for token's device session
    const currentDev = devices.find((d) => d.deviceId === payload.deviceId);
    if (currentDev) {
      let updated = false;
      const nowStr = new Date().toISOString();
      if (
        Math.abs(
          new Date(currentDev.lastActive).getTime() -
            new Date(nowStr).getTime(),
        ) > 30000
      ) {
        // update active time if > 30 seconds ago
        currentDev.lastActive = nowStr;
        updated = true;
      }
      if (ip && currentDev.ip !== ip) {
        currentDev.ip = ip;
        updated = true;
      }
      if (updated) {
        user.loggedInDevices = JSON.stringify(devices);
        await this.usersService.updateProfile(user.id, {
          loggedInDevices: user.loggedInDevices,
        } as any);
      }
    }

    return payload;
  }
}
