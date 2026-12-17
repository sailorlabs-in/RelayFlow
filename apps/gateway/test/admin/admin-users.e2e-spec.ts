import { User } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import type { ExecutionContext } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { In } from 'typeorm';

import { PlatformAdminGuard } from '../../src/app/auth/guards/platform-admin.guard';
import { api, data } from '../utils/http';
import {
  closeAllSockets,
  connectSocket,
  sleep,
  waitForEvent,
} from '../utils/socket';
import { createTestApp, QueueNames, type TestApp } from '../utils/test-app';
import {
  createUser,
  findUserRow,
  login,
  uniqueIdentity,
  updateUserRow,
  type TestUser,
} from '../utils/users';
import {
  cachedProfile,
  expectError,
  pushJobsFor,
  requestFriend,
  usersService,
} from '../users/helpers';

const SERVICE_EMAIL = 'service@sailorlabs.in';

describe('Admin: users (e2e)', () => {
  let t: TestApp;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t, { prefix: 'admin', role: 'admin' });
  });

  afterAll(async () => {
    closeAllSockets();
    await sleep(500);
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  const redis = () => t.redis.getClient();

  describe('PlatformAdminGuard', () => {
    it('requires a session', async () => {
      expectError(
        await api(t, 'get', '/admin/users'),
        401,
        ErrorCodes.NOT_AUTHENTICATED,
      );
    });

    it.each([
      ['get', '/admin/users'],
      ['get', '/admin/groups'],
      ['get', '/admin/update-notes'],
      ['post', '/admin/users/reset-all'],
      ['post', '/admin/update-notes'],
    ] as const)('rejects a regular user on %s %s', async (method, path) => {
      const user = await createUser(t, { prefix: 'notadmin' });

      expectError(
        await api(t, method, path, user, {}),
        403,
        ErrorCodes.PLATFORM_ADMIN_REQUIRED,
      );
    });

    it('rejects a request that reached it without an authenticated user', async () => {
      const guard = new PlatformAdminGuard(usersService(t));
      const context = {
        switchToHttp: () => ({ getRequest: () => ({}) }),
      } as unknown as ExecutionContext;

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        code: ErrorCodes.NOT_AUTHENTICATED,
      });
    });
  });

  describe('POST /admin/bootstrap', () => {
    it('requires an email', async () => {
      for (const body of [{}, { email: '   ' }]) {
        const res = await api(t, 'post', '/admin/bootstrap', null, body);
        expectError(res, 400, ErrorCodes.FIELD_REQUIRED);
        expect(res.body.message).toBe('Email is required');
      }
    });

    it('is sealed once a platform admin exists', async () => {
      const user = await createUser(t, { prefix: 'bootsealed' });

      const res = await api(t, 'post', '/admin/bootstrap', null, {
        email: user.email,
      });

      expectError(res, 403, ErrorCodes.BOOTSTRAP_DISABLED);
      expect((await findUserRow(t, user.id))?.role).toBe('user');
    });

    describe('with no platform admin yet', () => {
      let demoted: string[] = [];

      beforeEach(async () => {
        const repo = t.dataSource.getRepository(User);
        demoted = (await repo.find({ where: { role: 'admin' } })).map(
          (u) => u.id,
        );
        if (demoted.length) {
          await repo.update({ id: In(demoted) }, { role: 'user' });
        }
      });

      afterEach(async () => {
        const repo = t.dataSource.getRepository(User);
        await repo.update({ role: 'admin' }, { role: 'user' });
        for (const id of demoted) {
          await updateUserRow(t, id, { role: 'admin' });
        }
      });

      it('answers 404 for an unknown email', async () => {
        const email = `${uniqueIdentity('bootnone').username}@e2e.relayflow.test`;

        const res = await api(t, 'post', '/admin/bootstrap', null, { email });

        expectError(res, 404, ErrorCodes.USER_NOT_FOUND);
        expect(res.body.message).toBe(`No user found with email: ${email}`);
      });

      it('promotes the first admin (email matched case-insensitively)', async () => {
        const user = await createUser(t, { prefix: 'bootok' });

        const res = await api(t, 'post', '/admin/bootstrap', null, {
          email: `  ${user.email.toUpperCase()} `,
        }).expect(201);

        expect(data(res)).toEqual({
          success: true,
          message: `User "${user.email}" has been promoted to platform admin. Please log in again (or refresh) to load the updated role.`,
          userId: user.id,
        });
        expect((await findUserRow(t, user.id))?.role).toBe('admin');

        expectError(
          await api(t, 'post', '/admin/bootstrap', null, {
            email: user.email,
          }),
          403,
          ErrorCodes.BOOTSTRAP_DISABLED,
        );
      });

      // KNOWN BUG: bootstrap writes the role to the DB but leaves the cached
      // profile (role "user") in Redis. Signing in again re-saves that stale
      // cached entity (registerLoggedInDevice), silently demoting the new
      // admin, so the advertised "log in again" never grants access.
      it.failing(
        'lets the promoted admin in after signing in again',
        async () => {
          const user = await createUser(t, { prefix: 'bootstale' });
          await api(t, 'post', '/admin/bootstrap', null, {
            email: user.email,
          }).expect(201);

          const again = await login(t, user);
          expect(again.res.status).toBe(200);

          expect((await findUserRow(t, user.id))?.role).toBe('admin');
          await api(t, 'get', '/admin/users', {
            cookies: again.cookies,
          }).expect(200);
        },
      );
    });
  });

  describe('GET /admin/users', () => {
    it('lists users (no secrets) and hides the platform service account', async () => {
      const user = await createUser(t, { prefix: 'adlist' });
      const repo = t.dataSource.getRepository(User);
      let service = await repo.findOne({ where: { email: SERVICE_EMAIL } });
      const createdService = !service;
      if (!service) {
        service = await repo.save(
          repo.create({ email: SERVICE_EMAIL, passwordHash: 'x' }),
        );
      }

      try {
        const res = await api(t, 'get', '/admin/users', admin).expect(200);

        const list = data(res) as Array<Record<string, unknown>>;
        const row = list.find((u) => u.id === user.id);
        expect(row).toMatchObject({
          email: user.email,
          username: user.username,
          displayName: user.displayName,
          role: 'user',
          warnings: [],
          visibility: 'everyone',
        });
        expect(row).not.toHaveProperty('passwordHash');
        expect(row).not.toHaveProperty('loggedInDevices');
        expect(list.some((u) => u.email === SERVICE_EMAIL)).toBe(false);
        // Newest first.
        const times = list.map((u) =>
          new Date(u.createdAt as string).getTime(),
        );
        expect(times).toEqual([...times].sort((a, b) => b - a));
      } finally {
        if (createdService) {
          await repo.delete({ id: service.id });
        }
      }
    });

    it('overlays live presence from Redis', async () => {
      const live = await createUser(t, { prefix: 'adlive' });
      const noStatus = await createUser(t, { prefix: 'adnostatus' });
      const broken = await createUser(t, { prefix: 'adbroken' });
      const absent = await createUser(t, { prefix: 'adabsent' });
      await updateUserRow(t, absent.id, { status: 'away' });
      const lastSeen = new Date().toISOString();
      await redis().hset('presence:status', {
        [live.id]: JSON.stringify({ status: 'dnd', lastSeen }),
        [noStatus.id]: JSON.stringify({}),
        [broken.id]: '{not json',
      });

      try {
        const list = data(
          await api(t, 'get', '/admin/users', admin).expect(200),
        ) as Array<Record<string, unknown>>;
        const byId = (id: string) => list.find((u) => u.id === id);

        expect(byId(live.id)).toMatchObject({ status: 'dnd', lastSeen });
        // No status in the entry: keep the DB value.
        expect(byId(noStatus.id)).toMatchObject({
          status: 'online',
          lastSeen: null,
        });
        // Unreadable or missing presence means offline.
        expect(byId(broken.id)).toMatchObject({
          status: 'offline',
          lastSeen: null,
        });
        expect(byId(absent.id)).toMatchObject({
          status: 'offline',
          lastSeen: null,
        });
      } finally {
        await redis().hdel('presence:status', live.id, noStatus.id, broken.id);
      }
    });

    it('uses the stored status when nobody is online', async () => {
      const user = await createUser(t, { prefix: 'adempty' });
      await updateUserRow(t, user.id, { status: 'away' });
      const snapshot = await redis().hgetall('presence:status');
      await redis().del('presence:status');

      try {
        const list = data(
          await api(t, 'get', '/admin/users', admin).expect(200),
        ) as Array<Record<string, unknown>>;

        expect(list.find((u) => u.id === user.id)).toMatchObject({
          status: 'away',
          lastSeen: null,
        });
      } finally {
        if (Object.keys(snapshot).length) {
          await redis().hset('presence:status', snapshot);
        }
      }
    });

    it('uses the stored status when Redis is unavailable', async () => {
      const user = await createUser(t, { prefix: 'adnoredis' });
      await updateUserRow(t, user.id, { status: 'dnd' });
      jest
        .spyOn(redis(), 'hgetall')
        .mockRejectedValueOnce(new Error('redis down') as never);

      const list = data(
        await api(t, 'get', '/admin/users', admin).expect(200),
      ) as Array<Record<string, unknown>>;

      expect(list.find((u) => u.id === user.id)).toMatchObject({
        status: 'dnd',
        lastSeen: null,
      });
    });
  });

  describe('POST /admin/users/:userId/warning', () => {
    it('requires a message and an existing user', async () => {
      const user = await createUser(t, { prefix: 'warnerr' });

      for (const body of [{}, { message: '   ' }]) {
        const res = await api(
          t,
          'post',
          `/admin/users/${user.id}/warning`,
          admin,
          body,
        );
        expectError(res, 400, ErrorCodes.FIELD_REQUIRED);
        expect(res.body.message).toBe('Warning message is required');
      }

      expectError(
        await api(t, 'post', `/admin/users/${randomUUID()}/warning`, admin, {
          message: 'Be nice',
        }),
        404,
        ErrorCodes.USER_NOT_FOUND,
      );
    });

    it('appends the warning and tells the user in real time', async () => {
      const user = await createUser(t, { prefix: 'warn' });
      const socket = await connectSocket(t, user);
      const first = waitForEvent(socket, 'user.warned');

      const res = await api(
        t,
        'post',
        `/admin/users/${user.id}/warning`,
        admin,
        {
          message: '  Spam is not allowed  ',
        },
      ).expect(201);

      expect(data(res)).toEqual({
        success: true,
        warnings: ['Spam is not allowed'],
      });
      expect(await first).toEqual({
        warnings: ['Spam is not allowed'],
        latestWarning: 'Spam is not allowed',
      });

      const second = await api(
        t,
        'post',
        `/admin/users/${user.id}/warning`,
        admin,
        { message: 'Final warning' },
      ).expect(201);
      expect(data(second).warnings).toEqual([
        'Spam is not allowed',
        'Final warning',
      ]);
      expect((await findUserRow(t, user.id))?.warnings).toEqual([
        'Spam is not allowed',
        'Final warning',
      ]);
    });

    // KNOWN BUG: the warning is saved with the repository directly and the
    // cached profile is left stale, so the user's next profile save (which
    // writes the whole cached entity back) silently erases the warning.
    it.failing(
      'keeps the warning after the user edits their profile',
      async () => {
        const user = await createUser(t, { prefix: 'warnstale' });
        await api(t, 'post', `/admin/users/${user.id}/warning`, admin, {
          message: 'Recorded',
        }).expect(201);

        await api(t, 'patch', '/users/profile', user, {
          themeMode: 'dark',
        }).expect(200);

        expect((await findUserRow(t, user.id))?.warnings).toEqual(['Recorded']);
      },
    );
  });

  describe('POST /admin/users/:userId/role', () => {
    it('validates the role and the user', async () => {
      const user = await createUser(t, { prefix: 'roleerr' });

      expectError(
        await api(t, 'post', `/admin/users/${user.id}/role`, admin, {
          role: 'superuser',
        }),
        400,
        ErrorCodes.INVALID_PLATFORM_ROLE,
      );
      expectError(
        await api(t, 'post', `/admin/users/${randomUUID()}/role`, admin, {
          role: 'admin',
        }),
        404,
        ErrorCodes.USER_NOT_FOUND,
      );
    });

    it('promotes and demotes with immediate effect on access', async () => {
      const user = await createUser(t, { prefix: 'role' });
      await api(t, 'get', '/users/me', user).expect(200);
      const socket = await connectSocket(t, user);
      expectError(
        await api(t, 'get', '/admin/users', user),
        403,
        ErrorCodes.PLATFORM_ADMIN_REQUIRED,
      );
      const promoted = waitForEvent(socket, 'user.role.updated');

      const res = await api(t, 'post', `/admin/users/${user.id}/role`, admin, {
        role: 'admin',
      }).expect(201);

      expect(data(res)).toEqual({ success: true, role: 'admin' });
      expect(await promoted).toEqual({ role: 'admin' });
      expect((await findUserRow(t, user.id))?.role).toBe('admin');
      // The cached profile is patched in place, keeping its TTL.
      expect((await cachedProfile(t, user.id))?.role).toBe('admin');
      const ttl = await redis().ttl(`user:profile:${user.id}`);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(86400);
      await api(t, 'get', '/admin/users', user).expect(200);

      await api(t, 'post', `/admin/users/${user.id}/role`, admin, {
        role: 'user',
      }).expect(201);
      expectError(
        await api(t, 'get', '/admin/users', user),
        403,
        ErrorCodes.PLATFORM_ADMIN_REQUIRED,
      );
    });

    it('caches the full profile when none was cached', async () => {
      const user = await createUser(t, { prefix: 'rolenocache' });
      await redis().del(`user:profile:${user.id}`);

      await api(t, 'post', `/admin/users/${user.id}/role`, admin, {
        role: 'admin',
      }).expect(201);

      expect(await cachedProfile(t, user.id)).toMatchObject({
        id: user.id,
        email: user.email,
        role: 'admin',
      });
      expect(await redis().ttl(`user:profile:${user.id}`)).toBeGreaterThan(
        86000,
      );
    });

    it('gives a cache entry without expiry the default TTL', async () => {
      const user = await createUser(t, { prefix: 'rolettl' });
      const key = `user:profile:${user.id}`;
      await redis().persist(key);
      expect(await redis().ttl(key)).toBe(-1);

      await api(t, 'post', `/admin/users/${user.id}/role`, admin, {
        role: 'admin',
      }).expect(201);

      expect(await redis().ttl(key)).toBeGreaterThan(86000);
      expect((await cachedProfile(t, user.id))?.role).toBe('admin');
    });

    it('still updates the role when Redis is unavailable', async () => {
      const user = await createUser(t, { prefix: 'rolenoredis' });
      const client = redis();
      const realGet = client.get.bind(client);
      jest
        .spyOn(client, 'get')
        .mockImplementation(((key: string) =>
          key === `user:profile:${user.id}`
            ? Promise.reject(new Error('redis down'))
            : realGet(key)) as never);

      await api(t, 'post', `/admin/users/${user.id}/role`, admin, {
        role: 'admin',
      }).expect(201);

      expect((await findUserRow(t, user.id))?.role).toBe('admin');
    });
  });

  describe('POST /admin/users/:userId/reset', () => {
    const resetJob = async (needle: string) => {
      const [job] = (await pushJobsFor(t, needle)).filter(
        (j) => j.data.title === 'Silent Reset',
      );
      return job;
    };

    it('queues a silent reload for every registered device', async () => {
      const user = await createUser(t, { prefix: 'reset' });
      await updateUserRow(t, user.id, {
        loggedInDevices: JSON.stringify([
          { deviceId: 'a', notificationsEnabled: false },
          { deviceId: 'b' },
        ]),
      });

      const res = await api(
        t,
        'post',
        `/admin/users/${user.id}/reset`,
        admin,
      ).expect(201);

      expect(data(res)).toEqual({
        success: true,
        message: 'Silent hard reload command queued for user devices.',
      });
      // Muted devices are included: the reload is not a visible notification.
      expect((await resetJob(user.id)).data).toEqual({
        title: 'Silent Reset',
        body: 'silent',
        recipients: [`${user.id}:a`, `${user.id}:b`],
        silent: true,
        metadata: { action: 'clear-cache-reload' },
      });
    });

    it.each([
      ['no devices', '[]'],
      ['an unreadable device list', '{not json'],
      ['a device object instead of a list', '{"deviceId":"a"}'],
      ['no device column', null],
    ])('targets the user id with %s', async (_label, devices) => {
      const user = await createUser(t, { prefix: 'resetfb' });
      await updateUserRow(t, user.id, { loggedInDevices: devices as never });

      await api(t, 'post', `/admin/users/${user.id}/reset`, admin).expect(201);

      expect((await resetJob(user.id)).data.recipients).toEqual([user.id]);
    });

    it('answers 404 for an unknown user', async () => {
      expectError(
        await api(t, 'post', `/admin/users/${randomUUID()}/reset`, admin),
        404,
        ErrorCodes.USER_NOT_FOUND,
      );
    });
  });

  describe('POST /admin/users/reset-all', () => {
    it('queues one silent reload covering every user', async () => {
      const withDevices = await createUser(t, { prefix: 'resetall' });
      const noDevices = await createUser(t, { prefix: 'resetallnone' });
      const broken = await createUser(t, { prefix: 'resetallbroken' });
      await updateUserRow(t, noDevices.id, { loggedInDevices: '[]' });
      await updateUserRow(t, broken.id, { loggedInDevices: '{not json' });

      const res = await api(t, 'post', '/admin/users/reset-all', admin).expect(
        201,
      );

      const [job] = (
        await t.jobs(QueueNames.NOTIFICATIONS, 'send-push')
      ).filter((j) => j.data.title === 'Silent Reset All');
      expect(job.data).toMatchObject({
        body: 'silent',
        silent: true,
        metadata: { action: 'clear-cache-reload' },
      });
      const recipients = job.data.recipients as string[];
      expect(recipients).toEqual(
        expect.arrayContaining([
          `${withDevices.id}:${withDevices.deviceId}`,
          noDevices.id,
          broken.id,
          `${admin.id}:${admin.deviceId}`,
        ]),
      );
      expect(recipients).not.toContain(withDevices.id);
      expect(data(res)).toEqual({
        success: true,
        message: `Silent hard reload command queued for all registered users' devices (${recipients.length} targets).`,
      });
    });
  });

  describe('POST /admin/users/:userId/send-friend-request', () => {
    it('sends a request from the admin and notifies the target', async () => {
      const target = await createUser(t, { prefix: 'adfr' });
      const socket = await connectSocket(t, target);
      const received = waitForEvent(socket, 'friend.request.received');

      const res = await api(
        t,
        'post',
        `/admin/users/${target.id}/send-friend-request`,
        admin,
      ).expect(201);

      expect(data(res)).toMatchObject({
        success: true,
        friendship: {
          requesterId: admin.id,
          addresseeId: target.id,
          status: 'pending',
        },
      });
      expect((await received).id).toBe(data(res).friendship.id);
    });

    it('accepts straight away when the user already asked the admin', async () => {
      const target = await createUser(t, { prefix: 'adfracc' });
      const pending = await requestFriend(t, target, admin);
      const targetSocket = await connectSocket(t, target);
      const adminSocket = await connectSocket(t, admin);
      const toTarget = waitForEvent(targetSocket, 'friend.request.accepted');
      const toAdmin = waitForEvent(
        adminSocket,
        'friend.request.accepted',
        (f) => f.id === pending.id,
      );

      const res = await api(
        t,
        'post',
        `/admin/users/${target.id}/send-friend-request`,
        admin,
      ).expect(201);

      expect(data(res).friendship).toMatchObject({
        id: pending.id,
        status: 'accepted',
      });
      expect((await toTarget).id).toBe(pending.id);
      expect((await toAdmin).status).toBe('accepted');
    });

    it('rejects unknown users and the admin themselves', async () => {
      expectError(
        await api(
          t,
          'post',
          `/admin/users/${randomUUID()}/send-friend-request`,
          admin,
        ),
        404,
        ErrorCodes.USER_NOT_FOUND,
      );
      expectError(
        await api(
          t,
          'post',
          `/admin/users/${admin.id}/send-friend-request`,
          admin,
        ),
        400,
        ErrorCodes.FRIEND_REQUEST_TO_SELF,
      );
    });
  });

  describe('PATCH /admin/users/:userId/identity', () => {
    const patchIdentity = (userId: string, body: Record<string, unknown>) =>
      api(t, 'patch', `/admin/users/${userId}/identity`, admin, body);

    const identityJob = async (userId: string) => {
      const [job] = (await pushJobsFor(t, userId)).filter(
        (j) => j.data.metadata?.type === 'admin_identity_update',
      );
      return job;
    };

    it('validates the reason, the fields and the user', async () => {
      const user = await createUser(t, { prefix: 'iderr' });

      const noReason = await patchIdentity(user.id, {
        displayName: 'X',
        reason: '  ',
      });
      expectError(noReason, 400, ErrorCodes.FIELD_REQUIRED);
      expect(noReason.body.message).toBe(
        'A reason is required when modifying user identity.',
      );

      const nothing = await patchIdentity(user.id, { reason: 'Because' });
      expectError(nothing, 400, ErrorCodes.FIELD_REQUIRED);
      expect(nothing.body.message).toBe(
        'At least one of username or displayName must be provided.',
      );

      expectError(
        await patchIdentity(randomUUID(), {
          displayName: 'X',
          reason: 'Because',
        }),
        404,
        ErrorCodes.USER_NOT_FOUND,
      );
    });

    it('renames the user, notifies them and everyone, and queues a push', async () => {
      const user = await createUser(t, { prefix: 'id' });
      const watcher = await createUser(t, { prefix: 'idwatch' });
      const userSocket = await connectSocket(t, user);
      const watcherSocket = await connectSocket(t, watcher);
      const username = uniqueIdentity('idnew').username;
      const personal = waitForEvent(userSocket, 'admin.identity.updated');
      const broadcast = waitForEvent(
        watcherSocket,
        'user.profile.updated',
        (p) => p.userId === user.id,
      );

      const res = await patchIdentity(user.id, {
        displayName: '  Clean Name  ',
        username: `  ${username.toUpperCase()} `,
        reason: '  Offensive name  ',
      }).expect(200);

      const changes = ['Name to "Clean Name"', `username to "${username}"`];
      expect(data(res)).toEqual({
        success: true,
        changes,
        user: { id: user.id, username, displayName: 'Clean Name' },
      });
      expect(await findUserRow(t, user.id)).toMatchObject({
        username,
        displayName: 'Clean Name',
      });
      expect(await cachedProfile(t, user.id)).toBeNull();
      expect(await personal).toEqual({
        userId: user.id,
        changes: [
          { field: 'Name', value: 'Clean Name' },
          { field: 'username', value: username },
        ],
        reason: 'Offensive name',
        username,
        displayName: 'Clean Name',
      });
      expect(await broadcast).toEqual({
        userId: user.id,
        displayName: 'Clean Name',
        username,
      });
      expect((await identityJob(user.id)).data).toEqual({
        title: 'Account Identity Updated',
        body: `Relay Guardian AI changed your ${changes.join(' and ')} due to: Offensive name`,
        recipients: [`${user.id}:${user.deviceId}`],
        metadata: {
          type: 'admin_identity_update',
          userId: user.id,
          reason: 'Offensive name',
        },
      });
    });

    it('changes only the display name when the username is blank', async () => {
      const user = await createUser(t, { prefix: 'idname' });
      const watcher = await createUser(t, { prefix: 'idnamew' });
      const watcherSocket = await connectSocket(t, watcher);
      const broadcast = waitForEvent(
        watcherSocket,
        'user.profile.updated',
        (p) => p.userId === user.id,
      );

      const res = await patchIdentity(user.id, {
        displayName: 'Only Name',
        reason: 'Impersonation',
      }).expect(200);

      expect(data(res).changes).toEqual(['Name to "Only Name"']);
      expect(await broadcast).toEqual({
        userId: user.id,
        displayName: 'Only Name',
      });
      expect((await findUserRow(t, user.id))?.username).toBe(user.username);
    });

    it('changes only the username and allows keeping the same one', async () => {
      const user = await createUser(t, { prefix: 'iduser' });

      const res = await patchIdentity(user.id, {
        displayName: '   ',
        username: user.username.toUpperCase(),
        reason: 'Normalise',
      }).expect(200);

      expect(data(res).changes).toEqual([`username to "${user.username}"`]);
      expect((await findUserRow(t, user.id))?.displayName).toBe(
        user.displayName,
      );
    });

    it('rejects a username that belongs to someone else', async () => {
      const user = await createUser(t, { prefix: 'idtaken' });
      const other = await createUser(t, { prefix: 'idtakeno' });

      const res = await patchIdentity(user.id, {
        username: other.username,
        reason: 'Swap',
      });

      expectError(res, 409, ErrorCodes.USERNAME_TAKEN);
      expect(res.body.message).toBe(
        `Username "${other.username}" is already taken by another user.`,
      );
      expect((await findUserRow(t, user.id))?.username).toBe(user.username);
    });

    describe('push notification', () => {
      it('is skipped when the user turned notifications off', async () => {
        const user = await createUser(t, { prefix: 'idnopush' });
        await updateUserRow(t, user.id, { notificationsEnabled: false });

        await patchIdentity(user.id, {
          displayName: 'Quiet',
          reason: 'r',
        }).expect(200);

        expect(await identityJob(user.id)).toBeUndefined();
      });

      it('is skipped when every device is muted, and skips muted devices', async () => {
        const muted = await createUser(t, { prefix: 'idmuted' });
        await updateUserRow(t, muted.id, {
          loggedInDevices: JSON.stringify([
            { deviceId: 'm', notificationsEnabled: false },
          ]),
        });
        const mixed = await createUser(t, { prefix: 'idmixed' });
        await updateUserRow(t, mixed.id, {
          loggedInDevices: JSON.stringify([
            { deviceId: 'm', notificationsEnabled: false },
            { deviceId: 'on' },
          ]),
        });

        await patchIdentity(muted.id, { displayName: 'M', reason: 'r' }).expect(
          200,
        );
        await patchIdentity(mixed.id, { displayName: 'X', reason: 'r' }).expect(
          200,
        );

        expect(await identityJob(muted.id)).toBeUndefined();
        expect((await identityJob(mixed.id)).data.recipients).toEqual([
          `${mixed.id}:on`,
        ]);
      });

      it.each([
        ['no devices', '[]'],
        ['an unreadable device list', '{not json'],
        ['no device column', null],
      ])('targets the user id with %s', async (_label, devices) => {
        const user = await createUser(t, { prefix: 'idfb' });
        await updateUserRow(t, user.id, { loggedInDevices: devices as never });

        await patchIdentity(user.id, {
          displayName: 'Fallback',
          reason: 'r',
        }).expect(200);

        expect((await identityJob(user.id)).data.recipients).toEqual([user.id]);
      });

      it('does not fail the change when the queue is down', async () => {
        const user = await createUser(t, { prefix: 'idqfail' });
        jest
          .spyOn(t.queue(QueueNames.NOTIFICATIONS), 'add')
          .mockRejectedValueOnce(new Error('redis down'));
        const logged = jest
          .spyOn(console, 'error')
          .mockImplementation(() => undefined);

        await patchIdentity(user.id, {
          displayName: 'Still Renamed',
          reason: 'r',
        }).expect(200);

        expect((await findUserRow(t, user.id))?.displayName).toBe(
          'Still Renamed',
        );
        expect(logged).toHaveBeenCalledWith(
          'Failed to queue admin identity update push notification',
          expect.any(Error),
        );
      });

      it('still succeeds when the cache cannot be cleared', async () => {
        const user = await createUser(t, { prefix: 'idnodel' });
        jest
          .spyOn(redis(), 'del')
          .mockRejectedValueOnce(new Error('redis down') as never);

        await patchIdentity(user.id, {
          displayName: 'No Cache Drop',
          reason: 'r',
        }).expect(200);

        expect((await findUserRow(t, user.id))?.displayName).toBe(
          'No Cache Drop',
        );
      });
    });
  });
});
