import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { closeAllSockets, connectSocket, sleep } from '../utils/socket';
import { createTestApp, QueueNames, type TestApp } from '../utils/test-app';
import { createUser, login, type TestUser } from '../utils/users';
import { devicesOf, expectError, pushJobsFor, requestFriend } from './helpers';

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

describe('Users: devices (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    closeAllSockets();
    await sleep(500);
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  const register = (user: TestUser, deviceId: string, userAgent?: string) => {
    const req = api(t, 'post', '/users/devices/register', user, { deviceId });
    return userAgent === undefined
      ? req.unset('User-Agent')
      : req.set('User-Agent', userAgent);
  };

  describe('GET /users/devices', () => {
    it('lists the signed-in devices', async () => {
      const user = await createUser(t, { prefix: 'dev' });

      const res = await api(t, 'get', '/users/devices', user).expect(200);

      expect(data(res)).toEqual([
        expect.objectContaining({
          deviceId: user.deviceId,
          notificationsEnabled: true,
          lastActive: expect.any(String),
        }),
      ]);
    });

    it('requires a session', async () => {
      expectError(
        await api(t, 'get', '/users/devices'),
        401,
        ErrorCodes.NOT_AUTHENTICATED,
      );
    });
  });

  describe('POST /users/devices/register', () => {
    it('requires a device id', async () => {
      const user = await createUser(t, { prefix: 'devreg' });

      const res = await api(t, 'post', '/users/devices/register', user, {});

      expectError(res, 400, ErrorCodes.FIELD_REQUIRED);
      expect(res.body.message).toBe('Device ID / Token is required');
    });

    it.each([
      [CHROME_WINDOWS, 'Chrome on Windows'],
      [
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        'Safari on macOS',
      ],
      [
        'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0',
        'Firefox on Linux',
      ],
      [
        'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36 Edg/120',
        'Edge on Windows',
      ],
      [
        'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36 OPR/105',
        'Opera on Windows',
      ],
      ['Dalvik/2.1.0 (Android 14; Pixel 8)', 'Unknown Browser on Android'],
      ['RelayFlowApp/1.0 (iPad; iPadOS 17)', 'Unknown Browser on iOS'],
      [undefined, 'Unknown Browser on Unknown OS'],
    ])('describes "%s" as "%s"', async (userAgent, deviceInfo) => {
      const user = await createUser(t, { prefix: 'devua' });
      const deviceId = randomUUID();

      const res = await register(user, deviceId, userAgent).expect(201);

      expect(data(res).success).toBe(true);
      const added = (await devicesOf(t, user.id)).find(
        (d) => d.deviceId === deviceId,
      );
      expect(added).toMatchObject({
        deviceId,
        deviceInfo,
        userAgent: userAgent ?? 'Unknown Device',
        notificationsEnabled: true,
      });
      expect(JSON.parse(data(res).user.loggedInDevices)).toContainEqual(
        expect.objectContaining({ deviceId, deviceInfo }),
      );
    });

    it('records the client IP from X-Forwarded-For, or the socket address', async () => {
      const user = await createUser(t, { prefix: 'devip' });
      const proxied = randomUUID();
      const direct = randomUUID();

      await register(user, proxied, CHROME_WINDOWS)
        .set('X-Forwarded-For', ' 198.51.100.7 , 10.0.0.1')
        .expect(201);
      await register(user, direct, CHROME_WINDOWS).expect(201);

      const devices = await devicesOf(t, user.id);
      expect(devices.find((d) => d.deviceId === proxied)?.ip).toBe(
        '198.51.100.7',
      );
      expect(devices.find((d) => d.deviceId === direct)?.ip).toMatch(
        /127\.0\.0\.1/,
      );
    });

    it('refreshes an already registered device instead of duplicating it', async () => {
      const user = await createUser(t, { prefix: 'devrefresh' });
      const deviceId = randomUUID();
      await register(user, deviceId, CHROME_WINDOWS).expect(201);
      const [first] = (await devicesOf(t, user.id)).filter(
        (d) => d.deviceId === deviceId,
      );
      await api(t, 'patch', `/users/devices/${deviceId}/notification`, user, {
        enabled: false,
      }).expect(200);
      await sleep(5);

      await register(
        user,
        deviceId,
        'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0',
      )
        .set('X-Forwarded-For', '203.0.113.50')
        .expect(201);

      const matches = (await devicesOf(t, user.id)).filter(
        (d) => d.deviceId === deviceId,
      );
      expect(matches).toHaveLength(1);
      expect(matches[0]).toMatchObject({
        deviceInfo: 'Firefox on Linux',
        ip: '203.0.113.50',
        // A refresh keeps the device's notification choice.
        notificationsEnabled: false,
      });
      expect(new Date(matches[0].lastActive).getTime()).toBeGreaterThan(
        new Date(first.lastActive).getTime(),
      );
    });
  });

  describe('POST /users/devices/:deviceId/logout', () => {
    it('signs another device out: device row, refresh session and sockets', async () => {
      const user = await createUser(t, { prefix: 'devout' });
      const other = await login(t, user);
      expect(other.res.status).toBe(200);
      const otherCaller = { cookies: other.cookies };
      const otherSocket = await connectSocket(t, otherCaller);
      const disconnected = new Promise<string>((resolve) =>
        otherSocket.once('disconnect', resolve),
      );
      const sessionKey = `auth:refresh:${user.id}:${other.deviceId}`;
      expect(await t.redis.getClient().exists(sessionKey)).toBe(1);

      const res = await api(
        t,
        'post',
        `/users/devices/${other.deviceId}/logout`,
        user,
      ).expect(201);

      expect(data(res)).toEqual({ success: true });
      expect(await disconnected).toBe('io server disconnect');
      const devices = await devicesOf(t, user.id);
      expect(devices.map((d) => d.deviceId)).toEqual([user.deviceId]);
      expect(await t.redis.getClient().exists(sessionKey)).toBe(0);

      const revoked = await api(t, 'get', '/users/me', otherCaller);
      expectError(revoked, 401, ErrorCodes.SESSION_REVOKED);
      await api(t, 'get', '/users/me', user).expect(200);
    });

    it('is a no-op for an unknown device', async () => {
      const user = await createUser(t, { prefix: 'devoutx' });

      await api(
        t,
        'post',
        `/users/devices/${randomUUID()}/logout`,
        user,
      ).expect(201);

      expect((await devicesOf(t, user.id)).map((d) => d.deviceId)).toEqual([
        user.deviceId,
      ]);
    });
  });

  describe('PATCH /users/devices/:deviceId/notification', () => {
    it('mutes a device so pushes skip it, then unmutes it', async () => {
      const user = await createUser(t, { prefix: 'devmute' });
      const sender = await createUser(t, { prefix: 'devmutes' });
      const phone = randomUUID();
      await register(user, phone, CHROME_WINDOWS).expect(201);

      const res = await api(
        t,
        'patch',
        `/users/devices/${phone}/notification`,
        user,
        { enabled: false },
      ).expect(200);

      expect(data(res)).toEqual({ success: true });
      const devices = await devicesOf(t, user.id);
      expect(
        devices.find((d) => d.deviceId === phone)?.notificationsEnabled,
      ).toBe(false);

      await requestFriend(t, sender, user);
      const [job] = await pushJobsFor(t, user.id);
      expect(job.data.recipients).toEqual([`${user.id}:${user.deviceId}`]);

      await api(t, 'patch', `/users/devices/${phone}/notification`, user, {
        enabled: true,
      }).expect(200);
      expect(
        (await devicesOf(t, user.id)).find((d) => d.deviceId === phone)
          ?.notificationsEnabled,
      ).toBe(true);
    });

    it('leaves the list unchanged for an unknown device', async () => {
      const user = await createUser(t, { prefix: 'devmutex' });
      const before = await devicesOf(t, user.id);

      await api(
        t,
        'patch',
        `/users/devices/${randomUUID()}/notification`,
        user,
        { enabled: false },
      ).expect(200);

      expect(await devicesOf(t, user.id)).toEqual(before);
    });
  });

  describe('POST /users/devices/:deviceId/test-notification', () => {
    it('queues a test push naming the device', async () => {
      const user = await createUser(t, { prefix: 'devtest' });
      const deviceId = randomUUID();
      await register(user, deviceId, CHROME_WINDOWS).expect(201);

      const res = await api(
        t,
        'post',
        `/users/devices/${deviceId}/test-notification`,
        user,
      ).expect(201);

      expect(data(res)).toEqual({ success: true });
      const [job] = await pushJobsFor(t, `${user.id}:${deviceId}`);
      expect(job.data).toEqual({
        title: 'Test Notification',
        body: 'Hello! This is a test notification for your device: Chrome on Windows',
        recipients: [`${user.id}:${deviceId}`],
        metadata: { type: 'test_notification', deviceId },
      });
    });

    it('falls back to a generic name for an unknown device', async () => {
      const user = await createUser(t, { prefix: 'devtestx' });
      const deviceId = randomUUID();

      await api(
        t,
        'post',
        `/users/devices/${deviceId}/test-notification`,
        user,
      ).expect(201);

      const [job] = await pushJobsFor(t, `${user.id}:${deviceId}`);
      expect(job.data.body).toBe(
        'Hello! This is a test notification for your device: This Device',
      );
    });

    it('answers 500 notification-queue-failed when the queue is down', async () => {
      const user = await createUser(t, { prefix: 'devtestfail' });
      jest
        .spyOn(t.queue(QueueNames.NOTIFICATIONS), 'add')
        .mockRejectedValueOnce(new Error('redis down'));

      const res = await api(
        t,
        'post',
        `/users/devices/${user.deviceId}/test-notification`,
        user,
      );

      expectError(res, 500, ErrorCodes.NOTIFICATION_QUEUE_FAILED);
      expect(res.body.message).not.toMatch(/redis down/);
    });
  });
});
