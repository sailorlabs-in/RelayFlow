import type { Queue } from 'bullmq';
import { randomUUID } from 'crypto';

import { ChatService } from '../../src/app/chat/services/chat.service';
import { PresenceCleanupProcessor } from '../../src/app/realtime/processors/presence-cleanup.processor';
import { expectNoEvent, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';

import {
  closeSockets,
  connectReady,
  createDm,
  createGroupWithChannel,
  gatewayOf,
  insertMessage,
  messageRow,
  presenceOf,
  shutdown,
  updateMemberRow,
  waitUntil,
} from './helpers';

const MINUTE = 60 * 1000;

describe('Realtime presence (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  /** The queue instance the gateway itself injected. */
  const tasksQueue = (): Queue =>
    (gatewayOf(t) as any).realtimeTasksQueue as Queue;

  describe('user.status.update', () => {
    it('stores the status, broadcasts it and acknowledges the sender', async () => {
      const observer = await createUser(t);
      const user = await createUser(t);
      const watching = await connectReady(t, observer);
      const socket = await connectReady(t, user);

      const changed = waitForEvent(
        watching,
        'user.status.changed',
        (p) => p.userId === user.id && p.status === 'dnd',
      );
      const ack = waitForEvent(socket, 'user.status.ack');
      socket.emit('user.status.update', { status: 'dnd' });

      expect(await ack).toEqual({ status: 'dnd', autoStatus: 'online' });
      expect(await changed).toMatchObject({
        autoStatus: 'online',
        lastSeen: expect.any(String),
      });
      expect(await presenceOf(t, user.id)).toMatchObject({
        status: 'dnd',
        autoStatus: 'online',
      });
    });

    it('records an automatically detected away state', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);

      const ack = waitForEvent(socket, 'user.status.ack');
      socket.emit('user.status.update', { status: 'away', autoStatus: 'away' });

      expect(await ack).toEqual({ status: 'away', autoStatus: 'away' });
    });

    it('falls back to online for an unknown status', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);

      const ack = waitForEvent(socket, 'user.status.ack');
      socket.emit('user.status.update', { status: 'invisible-ish' });

      expect(await ack).toEqual({ status: 'online', autoStatus: 'online' });
      expect(await presenceOf(t, user.id)).toMatchObject({ status: 'online' });
    });

    it('marks the open conversation read when the user comes back online', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const aSocket = await connectReady(t, a);
      const bSocket = await connectReady(t, b);
      aSocket.emit('join.conversation', { conversationId: dm.id });
      await waitUntil(async () =>
        (await gatewayOf(t).server.in(`conv:${dm.id}`).fetchSockets()).some(
          (s) => s.data.userId === a.id,
        ),
      );

      // B is away while sitting in the conversation, so A's message stays unread.
      const away = waitForEvent(bSocket, 'user.status.ack');
      bSocket.emit('user.status.update', {
        status: 'away',
        autoStatus: 'away',
      });
      await away;
      bSocket.emit('join.conversation', { conversationId: dm.id });
      await waitUntil(async () =>
        (await gatewayOf(t).server.in(`conv:${dm.id}`).fetchSockets()).some(
          (s) => s.data.userId === b.id,
        ),
      );
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('user.status.update', { status: 'online' });

      expect(await read).toEqual({
        conversationId: dm.id,
        readBy: b.id,
        readByName: `@${b.username}`,
      });
      expect((await messageRow(t, message.id))?.isRead).toBe(true);
    });

    it('does not announce a ghost admin reading the channel', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await createGroupWithChannel(t, owner, [
        ghost,
      ]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const ownerSocket = await connectReady(t, owner);
      const ghostSocket = await connectReady(t, ghost);
      ownerSocket.emit('join.conversation', { conversationId: channel.id });
      ghostSocket.emit('join.conversation', { conversationId: channel.id });
      await waitUntil(
        async () =>
          (await gatewayOf(t).server.in(`conv:${channel.id}`).fetchSockets())
            .length === 2,
      );
      const message = await insertMessage(t, {
        conversationId: channel.id,
        senderId: owner.id,
      });

      const silent = expectNoEvent(
        ownerSocket,
        'messages.read',
        (p) => p.readBy === ghost.id,
        600,
      );
      ghostSocket.emit('user.status.update', { status: 'online' });

      await silent;
      await waitUntil(async () => (await messageRow(t, message.id))?.isRead);
    });

    it('still acknowledges when marking messages read fails', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const socket = await connectReady(t, a);
      socket.emit('join.conversation', { conversationId: dm.id });
      await waitUntil(
        async () =>
          (await gatewayOf(t).server.in(`conv:${dm.id}`).fetchSockets())
            .length === 1,
      );
      const markRead = jest
        .spyOn(t.app.get(ChatService), 'markMessagesAsRead')
        .mockRejectedValueOnce(new Error('db down'));

      const ack = waitForEvent(socket, 'user.status.ack');
      socket.emit('user.status.update', { status: 'online' });

      expect(await ack).toEqual({ status: 'online', autoStatus: 'online' });
      await waitUntil(() => markRead.mock.calls.length > 0);
      expect(socket.connected).toBe(true);
    });
  });

  describe('stale presence sweep', () => {
    const seed = (userId: string, presence: Record<string, unknown>) =>
      t.redis
        .getClient()
        .hset(
          'presence:status',
          userId,
          JSON.stringify({ userId, ...presence }),
        );

    it('marks users away for over 10 minutes offline and tells everyone', async () => {
      const observer = await createUser(t);
      const watching = await connectReady(t, observer);
      const stale = randomUUID();
      const recent = randomUUID();
      const manualAway = randomUUID();
      const corrupt = randomUUID();
      await seed(stale, {
        status: 'away',
        autoStatus: 'away',
        lastSeen: new Date(Date.now() - 11 * MINUTE).toISOString(),
      });
      await seed(recent, {
        status: 'away',
        autoStatus: 'away',
        lastSeen: new Date(Date.now() - MINUTE).toISOString(),
      });
      await seed(manualAway, {
        status: 'away',
        autoStatus: 'online',
        lastSeen: new Date(Date.now() - 60 * MINUTE).toISOString(),
      });
      await t.redis.getClient().hset('presence:status', corrupt, '{nope');

      try {
        const changed = waitForEvent(
          watching,
          'user.status.changed',
          (p) => p.userId === stale,
        );
        const offline = waitForEvent(
          watching,
          'user.offline',
          (p) => p.userId === stale,
        );
        await gatewayOf(t).checkAndCleanupAwayUsers();

        expect(await changed).toEqual({
          userId: stale,
          status: 'offline',
          autoStatus: 'away',
        });
        await offline;
        expect((await presenceOf(t, stale)).status).toBe('offline');
        expect((await presenceOf(t, recent)).status).toBe('away');
        expect((await presenceOf(t, manualAway)).status).toBe('away');
      } finally {
        await t.redis
          .getClient()
          .hdel('presence:status', stale, recent, manualAway, corrupt);
      }
    });

    it('logs and swallows Redis failures', async () => {
      jest
        .spyOn(t.redis.getClient(), 'hgetall')
        .mockRejectedValueOnce(new Error('redis down'));

      await expect(
        gatewayOf(t).checkAndCleanupAwayUsers(),
      ).resolves.toBeUndefined();
    });

    it('runs from the realtime-tasks processor for check-stale-presence jobs only', async () => {
      const processor = t.app.get(PresenceCleanupProcessor);
      const sweep = jest
        .spyOn(gatewayOf(t), 'checkAndCleanupAwayUsers')
        .mockResolvedValue(undefined);

      await processor.process({ name: 'something-else' } as any);
      expect(sweep).not.toHaveBeenCalled();

      await processor.process({ name: 'check-stale-presence' } as any);
      expect(sweep).toHaveBeenCalledTimes(1);
    });

    it('actually sweeps when the processor handles the job', async () => {
      const stale = randomUUID();
      await seed(stale, {
        status: 'away',
        autoStatus: 'away',
        lastSeen: new Date(Date.now() - 20 * MINUTE).toISOString(),
      });

      try {
        await t.app
          .get(PresenceCleanupProcessor)
          .process({ name: 'check-stale-presence' } as any);

        expect((await presenceOf(t, stale)).status).toBe('offline');
      } finally {
        await t.redis.getClient().hdel('presence:status', stale);
      }
    });
  });

  describe('stale presence scheduler', () => {
    it('registers the repeatable job every 2 minutes on boot', async () => {
      const queue = tasksQueue();
      const repeatable = await queue.getRepeatableJobs();

      expect(repeatable).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'check-stale-presence',
            pattern: '*/2 * * * *',
          }),
        ]),
      );
    });

    it('does not register the job twice', async () => {
      const queue = tasksQueue();
      const add = jest.spyOn(queue, 'add');

      await gatewayOf(t).onModuleInit();

      expect(add).not.toHaveBeenCalled();
    });

    it('registers the job when it is missing', async () => {
      const queue = tasksQueue();
      jest.spyOn(queue, 'getRepeatableJobs').mockResolvedValueOnce([]);
      const add = jest.spyOn(queue, 'add').mockResolvedValueOnce({} as any);

      await gatewayOf(t).onModuleInit();

      expect(add).toHaveBeenCalledWith(
        'check-stale-presence',
        {},
        expect.objectContaining({
          repeat: { pattern: '*/2 * * * *' },
          jobId: 'check-stale-presence',
        }),
      );
    });

    it('logs and swallows scheduler failures', async () => {
      jest
        .spyOn(tasksQueue(), 'getRepeatableJobs')
        .mockRejectedValueOnce(new Error('redis down'));

      await expect(gatewayOf(t).onModuleInit()).resolves.toBeUndefined();
    });
  });
});
