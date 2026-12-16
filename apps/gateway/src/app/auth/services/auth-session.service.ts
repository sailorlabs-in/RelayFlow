import { RedisService } from '@chat-app/redis';
import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';

import {
  REFRESH_REUSE_GRACE_MS,
  REFRESH_SESSION_KEY_PREFIX,
  ROTATE_REFRESH_SCRIPT,
} from '../constants/auth.constants';
import type { RefreshRotation } from '../types/auth.types';

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

/**
 * Stores the hash of the live refresh token for each (user, device) session
 * in Redis. Refresh tokens are single-use: each refresh rotates the hash, and
 * presenting an already-rotated token revokes the session.
 */
@Injectable()
export class AuthSessionService {
  constructor(private readonly redisService: RedisService) {}

  async create(
    userId: string,
    deviceId: string,
    refreshToken: string,
    ttlSeconds: number,
  ): Promise<void> {
    const key = this.key(userId, deviceId);
    await this.redis
      .multi()
      .del(key)
      .hset(key, 'current', sha256(refreshToken))
      .expire(key, ttlSeconds)
      .exec();
  }

  async rotate(
    userId: string,
    deviceId: string,
    presentedToken: string,
    nextToken: string,
    ttlSeconds: number,
  ): Promise<RefreshRotation> {
    const result = await this.redis.eval(
      ROTATE_REFRESH_SCRIPT,
      1,
      this.key(userId, deviceId),
      sha256(presentedToken),
      sha256(nextToken),
      Date.now().toString(),
      REFRESH_REUSE_GRACE_MS.toString(),
      ttlSeconds.toString(),
    );
    return result as RefreshRotation;
  }

  async revoke(userId: string, deviceId: string): Promise<void> {
    await this.redis.del(this.key(userId, deviceId));
  }

  private get redis() {
    return this.redisService.getClient();
  }

  private key(userId: string, deviceId: string): string {
    return `${REFRESH_SESSION_KEY_PREFIX}:${userId}:${deviceId}`;
  }
}
