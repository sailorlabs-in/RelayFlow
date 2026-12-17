import { User } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { createHash, randomBytes, randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { createTestApp, QueueNames, type TestApp } from '../utils/test-app';
import {
  befriend,
  createUser,
  DEFAULT_PASSWORD,
  encryptPassword,
  findUserRow,
  login,
  otpFromEmail,
  registerUser,
  uniqueIdentity,
  updateUserRow,
} from '../utils/users';
import { cachedProfile, devicesOf, expectError, usersService } from './helpers';

/**
 * UsersService behaviour reached through the account flows that use it
 * (sign-up, verification, 2FA, password reset, DMs), plus the defensive
 * branches no HTTP route can reach (corrupt columns, Redis outages).
 */
describe('Users: UsersService (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  const redis = () => t.redis.getClient();

  describe('account creation', () => {
    it('applies the default preferences and caches the new profile', async () => {
      const identity = uniqueIdentity('svcnew');

      const res = await api(t, 'post', '/auth/register', null, {
        email: identity.email,
        username: identity.username,
        password: encryptPassword(t, DEFAULT_PASSWORD),
      }).expect(201);

      const user = data(res);
      // Display name falls back to the username.
      expect(user).toMatchObject({
        displayName: identity.username,
        themeSchema: 'arctic_glass',
        themeMode: 'system',
        timeFormat: '12h',
        role: 'user',
      });
      expect(await cachedProfile(t, user.id)).toMatchObject({
        id: user.id,
        email: identity.email,
      });
    });

    it('refuses a second account with the same email or username', async () => {
      const existing = await registerUser(t, uniqueIdentity('svcdup'));

      const sameEmail = await api(t, 'post', '/auth/register', null, {
        ...uniqueIdentity('svcdup2'),
        email: existing.email,
        password: encryptPassword(t, DEFAULT_PASSWORD),
      });
      expectError(sameEmail, 409, ErrorCodes.EMAIL_EXISTS);

      const sameUsername = await api(t, 'post', '/auth/register', null, {
        ...uniqueIdentity('svcdup3'),
        username: existing.username,
        password: encryptPassword(t, DEFAULT_PASSWORD),
      });
      expectError(sameUsername, 409, ErrorCodes.USERNAME_TAKEN);

      const count = await t.dataSource.getRepository(User).count({
        where: [{ email: existing.email }, { username: existing.username }],
      });
      expect(count).toBe(1);
    });

    it('falls back to the email local part without a name or username', async () => {
      const email = `${uniqueIdentity('svcmail').username}@e2e.relayflow.test`;

      const user = await usersService(t).create(email, 'hash');

      expect(user.displayName).toBe(email.split('@')[0]);
      expect(user.username).toBeNull();
    });

    it('still registers when the profile cache is unavailable', async () => {
      const client = redis();
      const realSetex = client.setex.bind(client);
      jest
        .spyOn(client, 'setex')
        .mockImplementation(((key: string, ...rest: [number, string]) =>
          key.startsWith('user:profile:')
            ? Promise.reject(new Error('redis down'))
            : realSetex(key, ...rest)) as never);

      const user = await registerUser(t, uniqueIdentity('svcnocache'));

      expect(await findUserRow(t, user.id)).not.toBeNull();
      expect(await cachedProfile(t, user.id)).toBeNull();
    });
  });

  describe('email verification', () => {
    it('deletes the unverified account once its code has expired', async () => {
      const user = await registerUser(t, uniqueIdentity('svcexpired'));
      await redis().del(`otp:verification:${user.id}`);

      const res = await api(t, 'post', '/auth/verify-email', null, {
        email: user.email,
        otp: '123456',
        deviceId: randomUUID(),
      });

      expectError(res, 400, ErrorCodes.VERIFICATION_EXPIRED);
      expect(await findUserRow(t, user.id)).toBeNull();
      expect(await cachedProfile(t, user.id)).toBeNull();
    });

    it('verifies the account, refreshes the cache and drops the code', async () => {
      const user = await registerUser(t, uniqueIdentity('svcverify'));
      const otp = await otpFromEmail(t, 'send-verification-email', user.email);
      jest
        .spyOn(redis(), 'del')
        .mockRejectedValueOnce(new Error('redis down') as never);

      await api(t, 'post', '/auth/verify-email', null, {
        email: user.email,
        otp,
        deviceId: randomUUID(),
      }).expect(200);

      expect((await findUserRow(t, user.id))?.isVerified).toBe(true);
      expect((await cachedProfile(t, user.id))?.isVerified).toBe(true);
    });

    it('ignores a cache failure while deleting an account', async () => {
      const user = await registerUser(t, uniqueIdentity('svcdelfail'));
      jest
        .spyOn(redis(), 'del')
        .mockRejectedValueOnce(new Error('redis down') as never);

      await usersService(t).deleteUser(user.id);

      expect(await findUserRow(t, user.id)).toBeNull();
    });
  });

  describe('two-factor remembered devices', () => {
    const signInWith2fa = async (
      user: Awaited<ReturnType<typeof createUser>>,
      deviceId: string,
    ) => {
      const first = await login(t, user, { deviceId });
      expect(data(first.res).requires2FA).toBe(true);
      const otp = await otpFromEmail(t, 'send-2fa-email', user.email);
      return api(t, 'post', '/auth/verify-2fa', null, {
        userId: user.id,
        otp,
        deviceId,
        rememberDevice: true,
      }).expect(200);
    };

    it('remembers each device once', async () => {
      const user = await createUser(t, { prefix: 'svc2fa' });
      await api(t, 'patch', '/users/profile', user, {
        isTwoFactorEnabled: true,
      }).expect(200);
      const deviceId = randomUUID();

      await signInWith2fa(user, deviceId);
      await signInWith2fa(user, deviceId);

      const row = await findUserRow(t, user.id);
      expect(JSON.parse(row?.rememberedDevices ?? '[]')).toEqual([deviceId]);
      expect(await redis().get(`otp:2fa:${user.id}`)).toBeNull();
    });

    it.each([
      ['unreadable', '{not json'],
      ['not a list', '{"a":1}'],
    ])('replaces an %s remembered-devices column', async (_label, stored) => {
      const user = await createUser(t, { prefix: 'svc2fabad' });
      await updateUserRow(t, user.id, {
        isTwoFactorEnabled: true,
        rememberedDevices: stored,
      });
      const deviceId = randomUUID();

      await signInWith2fa(user, deviceId);

      const row = await findUserRow(t, user.id);
      expect(JSON.parse(row?.rememberedDevices ?? 'null')).toEqual([deviceId]);
    });
  });

  describe('password reset', () => {
    it('stores a reset token, then replaces the hash and clears the token', async () => {
      const user = await createUser(t, { prefix: 'svcreset' });
      await api(t, 'post', '/auth/forgot-password', null, {
        email: user.email,
      }).expect(200);
      const row = await findUserRow(t, user.id);
      expect(row?.resetPasswordToken).toMatch(/^[0-9a-f]{64}$/);
      expect(row?.resetPasswordExpiresAt).toBeInstanceOf(Date);
      const [job] = (
        await t.jobs(QueueNames.EMAILS, 'send-reset-password-email')
      ).filter((j) => j.data.email === user.email);
      expect(job.data.token).toBe(row?.resetPasswordToken);

      await api(t, 'post', '/auth/reset-password', null, {
        token: row?.resetPasswordToken,
        password: encryptPassword(t, 'Reset!Pass123'),
      }).expect(200);

      const after = await findUserRow(t, user.id);
      expect(after?.passwordHash).toMatch(/^\$argon2id\$/);
      expect(after?.passwordHash).not.toBe(row?.passwordHash);
      expect((await cachedProfile(t, user.id))?.passwordHash).toBe(
        after?.passwordHash,
      );
      const { res } = await login(t, { ...user, password: 'Reset!Pass123' });
      expect(data(res).user.id).toBe(user.id);
    });

    // KNOWN BUG: UsersService.resetUserPassword "clears" the token by setting
    // it to undefined, which TypeORM's save() skips, so the reset link stays
    // valid (and reusable) until it expires.
    it.failing('makes a used reset link unusable', async () => {
      const user = await createUser(t, { prefix: 'svcreset2' });
      await api(t, 'post', '/auth/forgot-password', null, {
        email: user.email,
      }).expect(200);
      const token = (await findUserRow(t, user.id))?.resetPasswordToken;
      await api(t, 'post', '/auth/reset-password', null, {
        token,
        password: encryptPassword(t, 'Reset!Pass123'),
      }).expect(200);

      const reuse = await api(t, 'post', '/auth/reset-password', null, {
        token,
        password: encryptPassword(t, 'Attacker!Pass1'),
      });

      expectError(reuse, 400, ErrorCodes.INVALID_RESET_LINK);
      expect((await findUserRow(t, user.id))?.resetPasswordToken).toBeNull();
    });
  });

  describe('legacy password hashes', () => {
    it('upgrades a SHA-256 hash to Argon2id on a correct login', async () => {
      const user = await createUser(t, { prefix: 'svclegacy' });
      const salt = randomBytes(16).toString('hex');
      const digest = createHash('sha256')
        .update(salt + user.password)
        .digest('hex');
      await updateUserRow(t, user.id, { passwordHash: `${salt}:${digest}` });

      const { res } = await login(t, user);

      expect(res.status).toBe(200);
      expect((await findUserRow(t, user.id))?.passwordHash).toMatch(
        /^\$argon2id\$/,
      );
    });
  });

  describe('friendship checks and bulk lookups (direct messages)', () => {
    it('only friends can open a DM, and the DM list resolves both profiles', async () => {
      const a = await createUser(t, { prefix: 'svcdm' });
      const b = await createUser(t, { prefix: 'svcdmb' });
      const stranger = await createUser(t, { prefix: 'svcdms' });

      expectError(
        await api(t, 'post', '/chat/conversations', a, {
          userIds: [a.id, stranger.id],
        }),
        403,
        ErrorCodes.DM_FRIENDS_ONLY,
      );

      await befriend(t, b, a);
      expect(await usersService(t).isFriend(a.id, b.id)).toBe(true);
      expect(await usersService(t).isFriend(b.id, a.id)).toBe(true);
      const convo = data(
        await api(t, 'post', '/chat/conversations', a, {
          userIds: [a.id, b.id],
        }).expect(201),
      );

      // One profile cached, one not: both come back.
      await redis().del(`user:profile:${b.id}`);
      const list = data(
        await api(t, 'get', '/chat/conversations', a).expect(200),
      );
      expect(JSON.stringify(list)).toContain(convo.id);
      expect(JSON.stringify(list)).toContain(b.id);
      expect(await cachedProfile(t, b.id)).toMatchObject({ id: b.id });
    });

    it('findByIds de-duplicates, skips unknown ids and survives Redis errors', async () => {
      const a = await createUser(t, { prefix: 'svcids' });
      const b = await createUser(t, { prefix: 'svcidsb' });
      const service = usersService(t);

      expect(await service.findByIds([])).toEqual([]);
      expect(await service.findByIds(undefined as never)).toEqual([]);

      await redis().del(`user:profile:${b.id}`);
      const found = await service.findByIds([a.id, b.id, a.id, randomUUID()]);
      expect(found.map((u) => u.id).sort()).toEqual([a.id, b.id].sort());

      jest
        .spyOn(redis(), 'mget')
        .mockRejectedValueOnce(new Error('redis down') as never);
      jest.spyOn(redis(), 'pipeline').mockImplementationOnce(() => {
        throw new Error('redis down');
      });
      const fallback = await service.findByIds([a.id, b.id]);
      expect(fallback.map((u) => u.id).sort()).toEqual([a.id, b.id].sort());

      expect(await service.findByIds([randomUUID()])).toEqual([]);
    });
  });

  describe('lookups', () => {
    it('findByEmailOrUsername trims input and ignores blanks', async () => {
      const user = await createUser(t, { prefix: 'svclookup' });
      const service = usersService(t);

      expect(await service.findByEmailOrUsername('   ')).toBeNull();
      expect(
        await service.findByEmailOrUsername(undefined as never),
      ).toBeNull();
      expect(
        (await service.findByEmailOrUsername(`  ${user.username} `))?.id,
      ).toBe(user.id);
      expect((await service.findByEmailOrUsername(user.email))?.id).toBe(
        user.id,
      );
    });

    it('isUsernameAvailable works without an excluded user', async () => {
      const user = await createUser(t, { prefix: 'svcavail' });

      expect(await usersService(t).isUsernameAvailable(user.username)).toBe(
        false,
      );
    });
  });

  describe('device list maintenance', () => {
    const corrupt = [
      ['missing', null],
      ['unreadable', '{not json'],
      ['not a list', '{"deviceId":"x"}'],
    ] as const;

    it.each(corrupt)(
      'registerLoggedInDevice starts a fresh list when it is %s',
      async (_label, stored) => {
        const user = await createUser(t, { prefix: 'svcreg' });
        await updateUserRow(t, user.id, { loggedInDevices: stored as never });

        const saved = await usersService(t).registerLoggedInDevice(user.id, {
          deviceId: 'fresh',
          userAgent: '',
          ip: '192.0.2.1',
        });

        expect(JSON.parse(saved.loggedInDevices ?? '[]')).toEqual([
          expect.objectContaining({
            deviceId: 'fresh',
            deviceInfo: 'Unknown Device',
            ip: '192.0.2.1',
          }),
        ]);
      },
    );

    it('registerLoggedInDevice without a device id changes nothing', async () => {
      const user = await createUser(t, { prefix: 'svcregnone' });
      const before = await devicesOf(t, user.id);

      const result = await usersService(t).registerLoggedInDevice(user.id, {
        deviceId: '',
        userAgent: 'x',
        ip: 'y',
      });

      expect(result.id).toBe(user.id);
      expect(await devicesOf(t, user.id)).toEqual(before);
    });

    it.each(corrupt)(
      'logoutDevice and toggleDeviceNotification cope when it is %s',
      async (_label, stored) => {
        const user = await createUser(t, { prefix: 'svclogout' });
        await updateUserRow(t, user.id, { loggedInDevices: stored as never });
        const service = usersService(t);

        await service.toggleDeviceNotification(user.id, 'x', false);
        expect((await findUserRow(t, user.id))?.loggedInDevices).toBe('[]');

        await updateUserRow(t, user.id, { loggedInDevices: stored as never });
        await service.logoutDevice(user.id, 'x');
        expect((await findUserRow(t, user.id))?.loggedInDevices).toBe('[]');
      },
    );

    it('keeps working when the cache cannot be refreshed', async () => {
      const user = await createUser(t, { prefix: 'svccache' });
      jest
        .spyOn(redis(), 'setex')
        .mockRejectedValue(new Error('redis down') as never);

      const saved = await usersService(t).toggleDeviceNotification(
        user.id,
        user.deviceId,
        false,
      );

      expect(JSON.parse(saved.loggedInDevices ?? '[]')[0]).toMatchObject({
        deviceId: user.deviceId,
        notificationsEnabled: false,
      });
    });
  });

  describe('findById', () => {
    it('can bypass the cache', async () => {
      const user = await createUser(t, { prefix: 'svcbypass' });
      await t.dataSource
        .getRepository(User)
        .update({ id: user.id }, { displayName: 'Fresh From DB' });

      const cached = await usersService(t).findById(user.id);
      const fresh = await usersService(t).findById(user.id, true);

      expect(cached.displayName).toBe(user.displayName);
      expect(fresh.displayName).toBe('Fresh From DB');
    });
  });
});
