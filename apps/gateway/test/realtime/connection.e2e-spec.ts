import { randomUUID } from 'crypto';

import { api } from '../utils/http';
import { connectSocket, expectNoEvent, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, updateUserRow } from '../utils/users';

import {
  closeSockets,
  connectReady,
  createGroupWithChannel,
  devicesJson,
  disconnectAndSettle,
  gatewayOf,
  openSocket,
  presenceOf,
  shutdown,
  updateMemberRow,
  waitUntil,
} from './helpers';

describe('Realtime connection (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  describe('handshake', () => {
    it('rejects a connection without a session cookie', async () => {
      await expect(connectSocket(t, null)).rejects.toThrow('unauthorized');
    });

    it('rejects an access cookie whose signature is not valid', async () => {
      await expect(
        connectSocket(t, null, { cookieHeader: 'rf_at=s%3Aforged.sig' }),
      ).rejects.toThrow('unauthorized');
    });

    it('rejects a session whose device was revoked', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, { loggedInDevices: devicesJson() });

      await expect(connectSocket(t, user)).rejects.toThrow('unauthorized');
    });

    it('accepts the session cookie and joins the private user room', async () => {
      const user = await createUser(t);

      await connectReady(t, user);

      const sockets = await gatewayOf(t)
        .server.in(`user:${user.id}`)
        .fetchSockets();
      expect(sockets).toHaveLength(1);
      expect(sockets[0].data).toMatchObject({
        userId: user.id,
        email: user.email,
        deviceId: user.deviceId,
      });
    });

    it('drops the socket when presence cannot be registered', async () => {
      const user = await createUser(t);
      const client = t.redis.getClient();
      const realHget = client.hget.bind(client);
      jest
        .spyOn(client, 'hget')
        .mockImplementation((key: any, field: any, ...rest: any[]) =>
          key === 'presence:status' && field === user.id
            ? Promise.reject(new Error('redis down'))
            : (realHget as any)(key, field, ...rest),
        );

      const socket = openSocket(t, user);
      const reason = await waitForEvent(socket, 'disconnect');

      expect(reason).toBe('io server disconnect');
      expect(socket.connected).toBe(false);
    });
  });

  describe('presence on connect', () => {
    it('marks the user online, tells everyone and syncs the newcomer', async () => {
      const observer = await createUser(t);
      const user = await createUser(t);
      const watching = await connectReady(t, observer);

      const changed = waitForEvent(
        watching,
        'user.status.changed',
        (p) => p.userId === user.id,
      );
      const online = waitForEvent(
        watching,
        'user.online',
        (p) => p.userId === user.id,
      );
      const socket = await connectReady(t, user);

      expect(await changed).toMatchObject({
        userId: user.id,
        status: 'online',
        autoStatus: 'online',
        lastSeen: expect.any(String),
      });
      await online;
      expect(await presenceOf(t, user.id)).toMatchObject({
        status: 'online',
        autoStatus: 'online',
      });
      expect(socket.syncs.fullSync.users).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ userId: user.id, status: 'online' }),
          expect.objectContaining({ userId: observer.id, status: 'online' }),
        ]),
      );
      expect(socket.syncs.presenceSync.onlineUserIds).toEqual(
        expect.arrayContaining([user.id, observer.id]),
      );
    });

    it('keeps a do-not-disturb status and a detected away state across reconnects', async () => {
      const observer = await createUser(t);
      const user = await createUser(t);
      const watching = await connectReady(t, observer);
      await t.redis.getClient().hset(
        'presence:status',
        user.id,
        JSON.stringify({
          userId: user.id,
          status: 'dnd',
          autoStatus: 'away',
          lastSeen: new Date().toISOString(),
        }),
      );

      const changed = waitForEvent(
        watching,
        'user.status.changed',
        (p) => p.userId === user.id,
      );
      const noLegacyOnline = expectNoEvent(
        watching,
        'user.online',
        (p) => p.userId === user.id,
        600,
      );
      await connectReady(t, user);

      expect(await changed).toMatchObject({
        status: 'dnd',
        autoStatus: 'away',
      });
      await noLegacyOnline;
    });

    it('keeps an invisible (offline) status on reconnect', async () => {
      const user = await createUser(t);
      await t.redis
        .getClient()
        .hset(
          'presence:status',
          user.id,
          JSON.stringify({ userId: user.id, status: 'offline' }),
        );

      const socket = await connectReady(t, user);

      expect(await presenceOf(t, user.id)).toMatchObject({
        status: 'offline',
        autoStatus: 'online',
      });
      expect(socket.syncs.presenceSync.onlineUserIds).not.toContain(user.id);
    });

    it('ignores corrupt presence entries, its own and other users', async () => {
      const user = await createUser(t);
      const corruptId = randomUUID();
      const sparseId = randomUUID();
      const client = t.redis.getClient();
      await client.hset('presence:status', user.id, '{not json');
      await client.hset('presence:status', corruptId, '{not json');
      await client.hset('presence:status', sparseId, '{}');

      try {
        const socket = await connectReady(t, user);

        expect(await presenceOf(t, user.id)).toMatchObject({
          status: 'online',
          autoStatus: 'online',
        });
        const ids = socket.syncs.fullSync.users.map((u) => u.userId);
        expect(ids).toContain(user.id);
        expect(ids).not.toContain(corruptId);
        expect(
          socket.syncs.fullSync.users.find((u) => u.userId === sparseId),
        ).toEqual({
          userId: sparseId,
          status: 'offline',
          autoStatus: 'online',
          lastSeen: undefined,
        });
      } finally {
        await client.hdel('presence:status', corruptId, sparseId);
      }
    });

    it('syncs voice states, hiding other ghost admins but not yourself', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await createGroupWithChannel(t, owner, [
        ghost,
      ]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const client = t.redis.getClient();
      const state = (muted: boolean) =>
        JSON.stringify({
          groupId: group.id,
          channelId: channel.id,
          isMuted: muted,
          isDeafened: false,
        });
      const corruptId = randomUUID();
      await client.hset('voice_states', owner.id, state(true));
      await client.hset('voice_states', ghost.id, state(false));
      await client.hset('voice_states', corruptId, 'nope');

      try {
        const viewer = await createUser(t);
        const plain = await connectReady(t, viewer);
        const ownView = await connectReady(t, ghost);

        const visible = plain.syncs.voiceSync.voiceStates;
        expect(visible).toContainEqual({
          userId: owner.id,
          groupId: group.id,
          channelId: channel.id,
          isMuted: true,
          isDeafened: false,
        });
        expect(visible.map((v) => v.userId)).not.toContain(ghost.id);
        expect(visible.map((v) => v.userId)).not.toContain(corruptId);
        expect(
          ownView.syncs.voiceSync.voiceStates.map((v) => v.userId),
        ).toContain(ghost.id);
      } finally {
        await client.hdel('voice_states', owner.id, ghost.id, corruptId);
      }
    });
  });

  describe('disconnect', () => {
    it('keeps the user online while another of their sockets is open', async () => {
      const observer = await createUser(t);
      const user = await createUser(t);
      const watching = await connectReady(t, observer);
      const first = await connectReady(t, user);
      await connectReady(t, user);

      const noAway = expectNoEvent(
        watching,
        'user.status.changed',
        (p) => p.userId === user.id,
        600,
      );
      first.close();

      await noAway;
      expect(await presenceOf(t, user.id)).toMatchObject({ status: 'online' });
    });

    it('marks the user away when the last socket closes', async () => {
      const observer = await createUser(t);
      const user = await createUser(t);
      const watching = await connectReady(t, observer);
      const socket = await connectReady(t, user);

      const away = waitForEvent(
        watching,
        'user.status.changed',
        (p) => p.userId === user.id,
      );
      const offline = waitForEvent(
        watching,
        'user.offline',
        (p) => p.userId === user.id,
      );
      socket.close();

      expect(await away).toMatchObject({ status: 'away', autoStatus: 'away' });
      await offline;
      expect(await presenceOf(t, user.id)).toMatchObject({
        status: 'away',
        autoStatus: 'away',
      });
    });

    describe('10s reconnect grace period', () => {
      /** Captures the delayed offline check instead of waiting 10 seconds. */
      const captureGraceTimer = () => {
        const captured: (() => Promise<void>)[] = [];
        const realSetTimeout = global.setTimeout;
        jest.spyOn(global, 'setTimeout').mockImplementation(((
          fn: (...args: any[]) => void,
          ms?: number,
          ...args: any[]
        ) => {
          if (ms === 10000) {
            captured.push(fn as () => Promise<void>);
            return realSetTimeout(() => undefined, 0);
          }
          return realSetTimeout(fn, ms, ...args);
        }) as typeof setTimeout);
        return captured;
      };

      it('marks the user offline when they did not come back', async () => {
        const observer = await createUser(t);
        const user = await createUser(t);
        const watching = await connectReady(t, observer);
        const socket = await connectReady(t, user);
        const timers = captureGraceTimer();

        await disconnectAndSettle(t, socket, user.id);
        await waitUntil(() => timers.length > 0);
        jest.restoreAllMocks();

        const offline = waitForEvent(
          watching,
          'user.status.changed',
          (p) => p.userId === user.id && p.status === 'offline',
        );
        await timers[0]();

        expect(await offline).toMatchObject({ autoStatus: 'offline' });
        expect(await presenceOf(t, user.id)).toMatchObject({
          status: 'offline',
          autoStatus: 'offline',
        });
      });

      it('keeps a do-not-disturb status when marking the user offline', async () => {
        const user = await createUser(t);
        const socket = await connectReady(t, user);
        const timers = captureGraceTimer();

        await disconnectAndSettle(t, socket, user.id);
        await waitUntil(() => timers.length > 0);
        jest.restoreAllMocks();
        await t.redis
          .getClient()
          .hset(
            'presence:status',
            user.id,
            JSON.stringify({ status: 'dnd', autoStatus: 'away' }),
          );
        await timers[0]();

        expect(await presenceOf(t, user.id)).toMatchObject({
          status: 'dnd',
          autoStatus: 'offline',
        });
      });

      it('falls back to offline when the cached presence is corrupt', async () => {
        const user = await createUser(t);
        const socket = await connectReady(t, user);
        const timers = captureGraceTimer();

        await disconnectAndSettle(t, socket, user.id);
        await waitUntil(() => timers.length > 0);
        jest.restoreAllMocks();
        await t.redis.getClient().hset('presence:status', user.id, '{bad');
        await timers[0]();

        expect(await presenceOf(t, user.id)).toMatchObject({
          status: 'offline',
        });
      });

      it('leaves the status alone when the user reconnected in time', async () => {
        const user = await createUser(t);
        const socket = await connectReady(t, user);
        const timers = captureGraceTimer();

        await disconnectAndSettle(t, socket, user.id);
        await waitUntil(() => timers.length > 0);
        jest.restoreAllMocks();
        await connectReady(t, user);
        await timers[0]();

        expect(await presenceOf(t, user.id)).toMatchObject({
          status: 'online',
        });
      });

      it('swallows errors from the delayed check', async () => {
        const user = await createUser(t);
        const socket = await connectReady(t, user);
        const timers = captureGraceTimer();

        await disconnectAndSettle(t, socket, user.id);
        await waitUntil(() => timers.length > 0);
        jest.restoreAllMocks();
        jest.spyOn(gatewayOf(t).server, 'in').mockImplementationOnce(() => {
          throw new Error('adapter down');
        });

        await expect(timers[0]()).resolves.toBeUndefined();
        expect(await presenceOf(t, user.id)).toMatchObject({ status: 'away' });
      });
    });
  });

  describe('disconnectDevice', () => {
    it('closes the sockets of a device when its session logs out', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);
      const closed = waitForEvent(socket, 'disconnect');

      await api(t, 'post', '/auth/logout', user).expect(200);

      expect(await closed).toBe('io server disconnect');
    });

    it('leaves the sockets of other devices connected', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);

      await gatewayOf(t).disconnectDevice(user.id, randomUUID());

      await expectNoEvent(socket, 'disconnect');
      expect(socket.connected).toBe(true);
    });

    it('logs and swallows adapter failures', async () => {
      jest.spyOn(gatewayOf(t).server, 'in').mockImplementationOnce(() => {
        throw new Error('adapter down');
      });

      await expect(
        gatewayOf(t).disconnectDevice(randomUUID(), randomUUID()),
      ).resolves.toBeUndefined();
    });
  });
});
