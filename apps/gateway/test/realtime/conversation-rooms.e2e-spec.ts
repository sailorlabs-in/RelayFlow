import { randomUUID } from 'crypto';

import {
  expectNoEvent,
  waitForEvent,
  type ClientSocket,
} from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, updateUserRow } from '../utils/users';

import {
  closeSockets,
  connectReady,
  createDm,
  createGroupWithChannel,
  gatewayOf,
  insertMessage,
  messageRow,
  receiptsOf,
  shutdown,
  updateMemberRow,
  waitForException,
  waitUntil,
} from './helpers';

describe('Realtime conversation rooms (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  const roomMembers = async (conversationId: string) =>
    (await gatewayOf(t).server.in(`conv:${conversationId}`).fetchSockets()).map(
      (s) => s.data.userId as string,
    );

  const join = async (
    socket: ClientSocket,
    conversationId: string,
    userId: string,
  ) => {
    socket.emit('join.conversation', { conversationId });
    await waitUntil(async () =>
      (await roomMembers(conversationId)).includes(userId),
    );
  };

  /** A and B are friends with a DM; A already sits in the room. */
  const dmWithAInRoom = async () => {
    const a = await createUser(t);
    const b = await createUser(t);
    const dm = await createDm(t, a, b);
    const aSocket = await connectReady(t, a);
    const bSocket = await connectReady(t, b);
    await join(aSocket, dm.id, a.id);
    return { a, b, dm, aSocket, bSocket };
  };

  describe('join.conversation', () => {
    it('joins the room, marks the history read and tells the room', async () => {
      const { a, b, dm, aSocket, bSocket } = await dmWithAInRoom();
      const fromA = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });
      const fromB = await insertMessage(t, {
        conversationId: dm.id,
        senderId: b.id,
      });

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('join.conversation', { conversationId: dm.id });

      expect(await read).toEqual({
        conversationId: dm.id,
        readBy: b.id,
        readByName: `@${b.username}`,
        readAt: expect.any(String),
      });
      expect(await roomMembers(dm.id)).toEqual(
        expect.arrayContaining([a.id, b.id]),
      );
      expect((await messageRow(t, fromA.id))?.isRead).toBe(true);
      expect(await receiptsOf(t, fromA.id)).toEqual([
        expect.objectContaining({ userId: b.id }),
      ]);
      expect((await messageRow(t, fromB.id))?.isRead).toBe(false);
    });

    it('does not duplicate receipts when joining again', async () => {
      const { a, b, dm, bSocket } = await dmWithAInRoom();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      await join(bSocket, dm.id, b.id);
      await waitUntil(async () => (await receiptsOf(t, message.id)).length);
      bSocket.emit('leave.conversation', { conversationId: dm.id });
      await waitUntil(async () => !(await roomMembers(dm.id)).includes(b.id));
      await join(bSocket, dm.id, b.id);

      expect(await receiptsOf(t, message.id)).toHaveLength(1);
    });

    it('accepts the conversation id wrapped in an object', async () => {
      const { b, dm, aSocket, bSocket } = await dmWithAInRoom();

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('join.conversation', {
        conversationId: { conversationId: dm.id },
      });

      expect((await read).conversationId).toBe(dm.id);
    });

    it('names a reader without a username after their email', async () => {
      const { b, dm, aSocket, bSocket } = await dmWithAInRoom();
      await updateUserRow(t, b.id, { username: null as never });

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('join.conversation', { conversationId: dm.id });

      expect((await read).readByName).toBe(`@${b.email.split('@')[0]}`);
    });

    it('rejects an unknown conversation', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);
      const conversationId = randomUUID();

      const error = waitForException(socket, 'join.conversation');
      socket.emit('join.conversation', { conversationId });

      expect((await error).cause.data).toEqual({ conversationId });
      expect(await roomMembers(conversationId)).toEqual([]);
    });

    it('rejects a DM the user is not part of', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const outsider = await createUser(t);
      const dm = await createDm(t, a, b);
      const socket = await connectReady(t, outsider);

      const error = waitForException(socket, 'join.conversation');
      socket.emit('join.conversation', { conversationId: dm.id });

      await error;
      expect(await roomMembers(dm.id)).not.toContain(outsider.id);
    });

    it('rejects a channel the user cannot read', async () => {
      const owner = await createUser(t);
      const member = await createUser(t);
      const { channel } = await createGroupWithChannel(t, owner, [member], {
        hiddenFromUserIds: [member.id],
      });
      const socket = await connectReady(t, member);

      const error = waitForException(socket, 'join.conversation');
      socket.emit('join.conversation', { conversationId: channel.id });

      await error;
      expect(await roomMembers(channel.id)).not.toContain(member.id);
    });

    it('lets members with access join a channel room', async () => {
      const owner = await createUser(t);
      const member = await createUser(t);
      const { channel } = await createGroupWithChannel(t, owner, [member]);
      const socket = await connectReady(t, member);

      await join(socket, channel.id, member.id);

      expect(await roomMembers(channel.id)).toEqual([member.id]);
    });

    it('leaves the previously open conversation', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const c = await createUser(t);
      const first = await createDm(t, a, b);
      const second = await createDm(t, a, c);
      const aSocket = await connectReady(t, a);
      const bSocket = await connectReady(t, b);
      await join(aSocket, first.id, a.id);
      await join(bSocket, first.id, b.id);

      await join(aSocket, second.id, a.id);

      expect(await roomMembers(first.id)).toEqual([b.id]);
      const missed = expectNoEvent(aSocket, 'typing.started');
      bSocket.emit('typing.started', { conversationId: first.id });
      await missed;
    });

    it('does not mark anything read while the user is away', async () => {
      const { a, b, dm, aSocket, bSocket } = await dmWithAInRoom();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });
      const ack = waitForEvent(bSocket, 'user.status.ack');
      bSocket.emit('user.status.update', { status: 'offline' });
      await ack;

      const noRead = expectNoEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      await join(bSocket, dm.id, b.id);

      await noRead;
      expect((await messageRow(t, message.id))?.isRead).toBe(false);
      expect(await receiptsOf(t, message.id)).toEqual([]);
    });

    it('treats unreadable presence as present', async () => {
      const { a, b, dm, aSocket, bSocket } = await dmWithAInRoom();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });
      await t.redis.getClient().hset('presence:status', b.id, '{corrupt');

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('join.conversation', { conversationId: dm.id });

      await read;
      expect((await messageRow(t, message.id))?.isRead).toBe(true);
    });

    it('marks the channel read for a ghost admin without telling anyone', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await createGroupWithChannel(t, owner, [
        ghost,
      ]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const message = await insertMessage(t, {
        conversationId: channel.id,
        senderId: owner.id,
      });
      const ownerSocket = await connectReady(t, owner);
      const ghostSocket = await connectReady(t, ghost);
      await join(ownerSocket, channel.id, owner.id);

      const silent = expectNoEvent(
        ownerSocket,
        'messages.read',
        (p) => p.readBy === ghost.id,
      );
      await join(ghostSocket, channel.id, ghost.id);

      await silent;
      await waitUntil(async () => (await messageRow(t, message.id))?.isRead);
    });
  });

  describe('leave.conversation', () => {
    it('stops room events for the socket', async () => {
      const { b, dm, aSocket, bSocket } = await dmWithAInRoom();
      await join(bSocket, dm.id, b.id);

      bSocket.emit('leave.conversation', { conversationId: dm.id });
      await waitUntil(async () => !(await roomMembers(dm.id)).includes(b.id));

      const missed = expectNoEvent(bSocket, 'typing.started');
      aSocket.emit('typing.started', { conversationId: dm.id });
      await missed;
    });

    it('accepts the conversation id wrapped in an object', async () => {
      const { a, dm, aSocket } = await dmWithAInRoom();

      aSocket.emit('leave.conversation', {
        conversationId: { conversationId: dm.id },
      });

      await waitUntil(async () => !(await roomMembers(dm.id)).includes(a.id));
    });
  });

  describe('messages.read', () => {
    it('marks the conversation read and tells the room', async () => {
      const { a, b, dm, aSocket, bSocket } = await dmWithAInRoom();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('messages.read', { conversationId: dm.id });

      expect(await read).toMatchObject({
        conversationId: dm.id,
        readByName: `@${b.username}`,
      });
      expect((await messageRow(t, message.id))?.isRead).toBe(true);
    });

    it('accepts the conversation id wrapped in an object', async () => {
      const { b, dm, aSocket, bSocket } = await dmWithAInRoom();

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('messages.read', {
        conversationId: { conversationId: dm.id },
      });

      expect((await read).conversationId).toBe(dm.id);
    });

    it('names a reader without a username after their email', async () => {
      const { b, dm, aSocket, bSocket } = await dmWithAInRoom();
      await updateUserRow(t, b.id, { username: null as never });

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      bSocket.emit('messages.read', { conversationId: dm.id });

      expect((await read).readByName).toBe(`@${b.email.split('@')[0]}`);
    });

    it('refuses read marks from users outside the conversation', async () => {
      const { a, dm, aSocket } = await dmWithAInRoom();
      const outsider = await createUser(t);
      const outsiderSocket = await connectReady(t, outsider);
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      const error = waitForException(outsiderSocket, 'messages.read');
      const nothing = expectNoEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === outsider.id,
      );
      outsiderSocket.emit('messages.read', { conversationId: dm.id });

      await error;
      await nothing;
      expect(await receiptsOf(t, message.id)).toEqual([]);
    });

    it('ignores an event without a conversation', async () => {
      const { b, aSocket, bSocket } = await dmWithAInRoom();

      const nothing = expectNoEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      const noError = expectNoEvent(bSocket, 'exception');
      bSocket.emit('messages.read', {});

      await Promise.all([nothing, noError]);
    });

    it('stays silent for a ghost admin', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await createGroupWithChannel(t, owner, [
        ghost,
      ]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const message = await insertMessage(t, {
        conversationId: channel.id,
        senderId: owner.id,
      });
      const ownerSocket = await connectReady(t, owner);
      const ghostSocket = await connectReady(t, ghost);
      await join(ownerSocket, channel.id, owner.id);

      const silent = expectNoEvent(
        ownerSocket,
        'messages.read',
        (p) => p.readBy === ghost.id,
      );
      ghostSocket.emit('messages.read', { conversationId: channel.id });

      await silent;
      await waitUntil(async () => (await messageRow(t, message.id))?.isRead);
    });
  });

  describe('typing indicators', () => {
    it('relays typing start and stop to the rest of the room only', async () => {
      const { a, b, dm, aSocket, bSocket } = await dmWithAInRoom();
      await join(bSocket, dm.id, b.id);

      const noEcho = expectNoEvent(aSocket, 'typing.started');
      const started = waitForEvent(bSocket, 'typing.started');
      aSocket.emit('typing.started', { conversationId: dm.id });
      expect(await started).toEqual({ conversationId: dm.id, userId: a.id });
      await noEcho;

      const stopped = waitForEvent(bSocket, 'typing.stopped');
      aSocket.emit('typing.stopped', { conversationId: dm.id });
      expect(await stopped).toEqual({ conversationId: dm.id, userId: a.id });
    });
  });
});
