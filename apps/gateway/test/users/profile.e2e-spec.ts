import { User } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import {
  closeAllSockets,
  connectSocket,
  expectNoEvent,
  sleep,
  waitForEvent,
} from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import {
  createUser,
  encryptPassword,
  findUserRow,
  login,
  uniqueIdentity,
  updateUserRow,
} from '../utils/users';
import { cachedProfile, expectError, SECRET_USER_FIELDS } from './helpers';

describe('Users: profile (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    closeAllSockets();
    // Let the server finish its disconnect handlers before Redis closes.
    await sleep(500);
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  describe('GET /users/me', () => {
    it('requires a session cookie', async () => {
      const res = await api(t, 'get', '/users/me');

      expectError(res, 401, ErrorCodes.NOT_AUTHENTICATED);
    });

    it('returns the caller profile and caches it in Redis', async () => {
      const user = await createUser(t, { prefix: 'me' });
      await t.redis.getClient().del(`user:profile:${user.id}`);

      const res = await api(t, 'get', '/users/me', user).expect(200);

      expect(res.body.success).toBe(true);
      expect(data(res)).toMatchObject({
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.displayName,
        isVerified: true,
        role: 'user',
      });
      expect(await cachedProfile(t, user.id)).toMatchObject({
        id: user.id,
        email: user.email,
      });
    });

    it('hides secrets from the owner but keeps their device list', async () => {
      const user = await createUser(t, { prefix: 'meself' });
      await api(t, 'post', '/users/devices/register', user, {
        deviceId: 'self-view-device',
      }).expect(201);

      const me = data(await api(t, 'get', '/users/me', user).expect(200));

      expect(me.loggedInDevices).toContain('self-view-device');
      for (const field of SECRET_USER_FIELDS.filter(
        (f) => f !== 'loggedInDevices',
      )) {
        expect(me).not.toHaveProperty(field);
      }
    });

    it('serves the cached profile until the cache entry is dropped', async () => {
      const user = await createUser(t, { prefix: 'mecache' });
      await api(t, 'get', '/users/me', user).expect(200);
      // Write behind the cache's back.
      await t.dataSource
        .getRepository(User)
        .update({ id: user.id }, { displayName: 'Changed In DB' });

      const cached = data(await api(t, 'get', '/users/me', user).expect(200));
      expect(cached.displayName).toBe(user.displayName);

      await t.redis.getClient().del(`user:profile:${user.id}`);
      const fresh = data(await api(t, 'get', '/users/me', user).expect(200));
      expect(fresh.displayName).toBe('Changed In DB');
    });

    it('falls back to the database when Redis reads fail', async () => {
      const user = await createUser(t, { prefix: 'meredis' });
      await api(t, 'get', '/users/me', user).expect(200);
      const client = t.redis.getClient();
      const realGet = client.get.bind(client);
      jest
        .spyOn(client, 'get')
        .mockImplementation(((key: string) =>
          key.startsWith('user:profile:')
            ? Promise.reject(new Error('redis down'))
            : realGet(key)) as never);
      jest
        .spyOn(client, 'setex')
        .mockRejectedValue(new Error('redis down') as never);

      const res = await api(t, 'get', '/users/me', user).expect(200);

      expect(data(res).id).toBe(user.id);
    });
  });

  describe('GET /users/:id', () => {
    it('returns a public profile by id', async () => {
      const user = await createUser(t, { prefix: 'byid' });
      const viewer = await createUser(t, { prefix: 'byidviewer' });

      const res = await api(t, 'get', `/users/${user.id}`, viewer).expect(200);

      expect(data(res)).toMatchObject({
        id: user.id,
        username: user.username,
        displayName: user.displayName,
      });
    });

    it('answers 404 for an unknown id', async () => {
      const viewer = await createUser(t, { prefix: 'byid404' });

      const res = await api(t, 'get', `/users/${randomUUID()}`, viewer);

      expectError(res, 404, ErrorCodes.USER_NOT_FOUND);
    });

    it('requires a session', async () => {
      const user = await createUser(t, { prefix: 'byidanon' });

      await api(t, 'get', `/users/${user.id}`).expect(401);
    });

    it('does not expose secret fields', async () => {
      const user = await createUser(t, { prefix: 'byidleak' });
      const viewer = await createUser(t, { prefix: 'byidleakv' });

      const res = await api(t, 'get', `/users/${user.id}`, viewer).expect(200);

      for (const field of SECRET_USER_FIELDS) {
        expect(data(res)).not.toHaveProperty(field);
      }
    });
  });

  describe('GET /users/search', () => {
    it('matches display names and emails case-insensitively', async () => {
      const marker = `Srch${randomUUID().slice(0, 6)}`;
      const user = await createUser(t, { displayName: `Zed ${marker}` });
      const other = await createUser(t, { prefix: 'srchother' });
      const viewer = await createUser(t, { prefix: 'srchviewer' });

      const byName = data(
        await api(
          t,
          'get',
          `/users/search?query=${marker.toUpperCase()}`,
          viewer,
        ).expect(200),
      );
      expect(byName.map((u: User) => u.id)).toEqual([user.id]);

      const byEmail = data(
        await api(
          t,
          'get',
          `/users/search?query=${encodeURIComponent(other.email)}`,
          viewer,
        ).expect(200),
      );
      expect(byEmail.map((u: User) => u.id)).toEqual([other.id]);
    });

    it('lists everyone when the query is missing', async () => {
      const user = await createUser(t, { prefix: 'srchall' });

      const res = await api(t, 'get', '/users/search', user).expect(200);

      expect(data(res).map((u: User) => u.id)).toContain(user.id);
    });

    it('requires a session', async () => {
      await api(t, 'get', '/users/search?query=a').expect(401);
    });

    it('does not expose secret fields', async () => {
      const user = await createUser(t, { prefix: 'srchleak' });
      const viewer = await createUser(t, { prefix: 'srchleakv' });

      const res = await api(
        t,
        'get',
        `/users/search?query=${encodeURIComponent(user.email)}`,
        viewer,
      ).expect(200);

      for (const field of SECRET_USER_FIELDS) {
        expect(data(res)[0]).not.toHaveProperty(field);
      }
    });
  });

  describe('GET /users/check-username', () => {
    it('reports free, taken, own and too-short usernames', async () => {
      const user = await createUser(t, { prefix: 'chk' });
      const other = await createUser(t, { prefix: 'chkother' });
      const check = async (username: string) =>
        data(
          await api(
            t,
            'get',
            `/users/check-username?username=${encodeURIComponent(username)}`,
            user,
          ).expect(200),
        ).available;

      expect(await check(uniqueIdentity('free').username)).toBe(true);
      expect(await check(other.username)).toBe(false);
      // Normalised before the lookup.
      expect(await check(`  ${other.username.toUpperCase()} `)).toBe(false);
      // The caller's own name does not count as taken.
      expect(await check(user.username)).toBe(true);
      expect(await check('ab')).toBe(false);
    });

    it('requires a session', async () => {
      const res = await api(t, 'get', '/users/check-username?username=abc');

      expectError(res, 401, ErrorCodes.NOT_AUTHENTICATED);
    });

    // KNOWN BUG: without ?username the service calls undefined.toLowerCase()
    // and the request fails with a 500 instead of a client error.
    it.failing(
      'answers a client error when the username is missing',
      async () => {
        const user = await createUser(t, { prefix: 'chknone' });

        const res = await api(t, 'get', '/users/check-username', user);

        expect(res.status).toBeLessThan(500);
      },
    );
  });

  describe('PATCH /users/profile', () => {
    it('updates every settings field and persists it to the DB and cache', async () => {
      const user = await createUser(t, { prefix: 'prof' });
      const changes = {
        themeMode: 'dark',
        themeSchema: 'emerald',
        timeFormat: '24h',
        status: 'away',
        visibility: 'friends_of_friends',
        notificationsEnabled: false,
        notificationsDmEnabled: false,
        notificationsGroupEnabled: false,
        groupNotificationPref: 'mention',
        notificationsInAppEnabled: false,
        notificationsFriendRequestEnabled: false,
        isTwoFactorEnabled: true,
        twoFactorOnlyNewDevice: true,
        groupOrder: '["g1","g2"]',
        customThemes: '[{"name":"mine"}]',
        hotReactions: '["👍","🔥"]',
        retentionMediaDays: 60,
        retentionMessageDays: 45,
      };

      const res = await api(t, 'patch', '/users/profile', user, changes).expect(
        200,
      );

      expect(data(res)).toMatchObject(changes);
      expect(await findUserRow(t, user.id)).toMatchObject(changes);
      expect(await cachedProfile(t, user.id)).toMatchObject(changes);
    });

    it('ignores fields a user must not set on themselves', async () => {
      const user = await createUser(t, { prefix: 'profesc' });

      const res = await api(t, 'patch', '/users/profile', user, {
        role: 'admin',
        warnings: [],
        email: 'hijack@e2e.relayflow.test',
        themeMode: 'light',
      }).expect(200);

      expect(data(res)).toMatchObject({
        role: 'user',
        email: user.email,
        themeMode: 'light',
      });
      expect(await findUserRow(t, user.id)).toMatchObject({
        role: 'user',
        email: user.email,
      });
    });

    it('normalises a new username and rejects one that is taken', async () => {
      const user = await createUser(t, { prefix: 'profuser' });
      const other = await createUser(t, { prefix: 'profuserother' });
      const wanted = uniqueIdentity('renamed').username;

      const res = await api(t, 'patch', '/users/profile', user, {
        username: `  ${wanted.toUpperCase()}  `,
      }).expect(200);
      expect(data(res).username).toBe(wanted);

      const taken = await api(t, 'patch', '/users/profile', user, {
        username: other.username.toUpperCase(),
      });
      expectError(taken, 409, ErrorCodes.USERNAME_TAKEN);
      expect((await findUserRow(t, user.id))?.username).toBe(wanted);

      // A blank username is ignored rather than clearing the column.
      const blank = await api(t, 'patch', '/users/profile', user, {
        username: '   ',
      }).expect(200);
      expect(data(blank).username).toBe(wanted);
    });

    it('changes the password (RSA-encrypted) so only the new one signs in', async () => {
      const user = await createUser(t, { prefix: 'profpw' });
      const before = (await findUserRow(t, user.id))?.passwordHash;

      await api(t, 'patch', '/users/profile', user, {
        password: encryptPassword(t, 'BrandNew!Pass99'),
      }).expect(200);

      const after = (await findUserRow(t, user.id))?.passwordHash;
      expect(after).toMatch(/^\$argon2id\$/);
      expect(after).not.toBe(before);

      const oldLogin = await login(t, user);
      expectError(oldLogin.res, 401, ErrorCodes.INVALID_CREDENTIALS);
      const newLogin = await login(t, { ...user, password: 'BrandNew!Pass99' });
      expect(newLogin.res.status).toBe(200);
      expect(data(newLogin.res).user.id).toBe(user.id);
    });

    it('rejects a password that is not ciphertext and leaves the hash alone', async () => {
      const user = await createUser(t, { prefix: 'profpwbad' });
      const before = (await findUserRow(t, user.id))?.passwordHash;

      const res = await api(t, 'patch', '/users/profile', user, {
        password: 'plain-text',
      });

      expectError(res, 400, ErrorCodes.UNREADABLE_PASSWORD);
      expect((await findUserRow(t, user.id))?.passwordHash).toBe(before);
    });

    it('treats an empty password as "unchanged"', async () => {
      const user = await createUser(t, { prefix: 'profpwempty' });
      const before = (await findUserRow(t, user.id))?.passwordHash;

      await api(t, 'patch', '/users/profile', user, {
        password: '',
        displayName: 'Still Me',
      }).expect(200);

      const row = await findUserRow(t, user.id);
      expect(row?.passwordHash).toBe(before);
      expect(row?.displayName).toBe('Still Me');
    });

    it('validates media retention (infinity is admin-only)', async () => {
      const user = await createUser(t, { prefix: 'retm' });
      const admin = await createUser(t, { prefix: 'retmadmin', role: 'admin' });

      for (const days of [15, 30, 60, 90]) {
        const res = await api(t, 'patch', '/users/profile', user, {
          retentionMediaDays: days,
        }).expect(200);
        expect(data(res).retentionMediaDays).toBe(days);
      }

      const infinity = await api(t, 'patch', '/users/profile', user, {
        retentionMediaDays: 0,
      });
      expectError(infinity, 403, ErrorCodes.RETENTION_INFINITY_NOT_ALLOWED);

      const odd = await api(t, 'patch', '/users/profile', user, {
        retentionMediaDays: 45,
      });
      expectError(odd, 400, ErrorCodes.INVALID_RETENTION_OPTION);
      expect(odd.body.message).toMatch(/media retention/);
      expect((await findUserRow(t, user.id))?.retentionMediaDays).toBe(90);

      const adminRes = await api(t, 'patch', '/users/profile', admin, {
        retentionMediaDays: 0,
      }).expect(200);
      expect(data(adminRes).retentionMediaDays).toBe(0);
    });

    it('validates message retention (0 means keep forever)', async () => {
      const user = await createUser(t, { prefix: 'retmsg' });

      for (const days of [15, 30, 45, 60, 90, 180, 0]) {
        const res = await api(t, 'patch', '/users/profile', user, {
          retentionMessageDays: days,
        }).expect(200);
        expect(data(res).retentionMessageDays).toBe(days);
      }

      const res = await api(t, 'patch', '/users/profile', user, {
        retentionMessageDays: 7,
      });
      expectError(res, 400, ErrorCodes.INVALID_RETENTION_OPTION);
      expect(res.body.message).toMatch(/message retention/);
      expect((await findUserRow(t, user.id))?.retentionMessageDays).toBe(0);
    });

    it('still succeeds when the profile cache cannot be written', async () => {
      const user = await createUser(t, { prefix: 'profredis' });
      jest
        .spyOn(t.redis.getClient(), 'setex')
        .mockRejectedValue(new Error('redis down') as never);

      const res = await api(t, 'patch', '/users/profile', user, {
        themeMode: 'dark',
      }).expect(200);

      expect(data(res).themeMode).toBe('dark');
      expect((await findUserRow(t, user.id))?.themeMode).toBe('dark');
    });

    describe('broadcasts', () => {
      it('sends user.self.updated to the owner and public fields to everyone', async () => {
        const user = await createUser(t, { prefix: 'bcast' });
        const watcher = await createUser(t, { prefix: 'bcastwatch' });
        const ownSocket = await connectSocket(t, user);
        const watcherSocket = await connectSocket(t, watcher);
        const username = uniqueIdentity('bcastnew').username;

        const self = waitForEvent(ownSocket, 'user.self.updated');
        const publicUpdate = waitForEvent(
          watcherSocket,
          'user.profile.updated',
          (p) => p.userId === user.id,
        );
        await api(t, 'patch', '/users/profile', user, {
          displayName: 'Broadcast Name',
          username,
          avatarUrl: 'https://cdn.e2e.test/a.png',
          avatarThumbnailUrl: 'https://cdn.e2e.test/a_thumb.png',
          themeMode: 'dark',
        }).expect(200);

        expect(await self).toMatchObject({
          id: user.id,
          displayName: 'Broadcast Name',
          themeMode: 'dark',
        });
        // Only public fields are broadcast, never private settings.
        expect(await publicUpdate).toEqual({
          userId: user.id,
          displayName: 'Broadcast Name',
          username,
          avatarUrl: 'https://cdn.e2e.test/a.png',
          avatarThumbnailUrl: 'https://cdn.e2e.test/a_thumb.png',
        });
      });

      it('keeps private-only changes off the public channel', async () => {
        const user = await createUser(t, { prefix: 'bcastpriv' });
        const watcher = await createUser(t, { prefix: 'bcastprivw' });
        const ownSocket = await connectSocket(t, user);
        const watcherSocket = await connectSocket(t, watcher);

        const self = waitForEvent(ownSocket, 'user.self.updated');
        const none = expectNoEvent(
          watcherSocket,
          'user.profile.updated',
          (p) => p.userId === user.id,
        );
        await api(t, 'patch', '/users/profile', user, {
          themeSchema: 'midnight',
        }).expect(200);

        expect((await self).themeSchema).toBe('midnight');
        await none;
      });

      it('broadcasts only the public field that changed', async () => {
        const user = await createUser(t, { prefix: 'bcastone' });
        const watcher = await createUser(t, { prefix: 'bcastonew' });
        const watcherSocket = await connectSocket(t, watcher);

        const publicUpdate = waitForEvent(
          watcherSocket,
          'user.profile.updated',
          (p) => p.userId === user.id,
        );
        await api(t, 'patch', '/users/profile', user, {
          avatarUrl: 'https://cdn.e2e.test/only.png',
        }).expect(200);

        expect(await publicUpdate).toEqual({
          userId: user.id,
          avatarUrl: 'https://cdn.e2e.test/only.png',
        });
      });
    });

    it('turns on two-factor sign-in for the next login', async () => {
      const user = await createUser(t, { prefix: 'prof2fa' });
      await api(t, 'patch', '/users/profile', user, {
        isTwoFactorEnabled: true,
      }).expect(200);

      const { res } = await login(t, user);

      expect(res.status).toBe(200);
      expect(data(res)).toMatchObject({ requires2FA: true, userId: user.id });
      await updateUserRow(t, user.id, { isTwoFactorEnabled: false });
    });
  });
});
