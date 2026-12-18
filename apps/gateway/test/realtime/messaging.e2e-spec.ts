import { Message } from '@chat-app/database';
import type { Queue } from 'bullmq';
import { randomUUID } from 'crypto';

import { GroupsService } from '../../src/app/groups/services/groups.service';
import { UsersService } from '../../src/app/users/services/users.service';
import { api, data } from '../utils/http';
import {
  expectNoEvent,
  waitForEvent,
  type ClientSocket,
} from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { befriend, createUser, updateUserRow } from '../utils/users';

import {
  closeSockets,
  connectReady,
  createDm,
  createGroupWithChannel,
  devicesJson,
  expectNoPush,
  gatewayOf,
  grant,
  messageRow,
  receiptsOf,
  shutdown,
  unfriend,
  updateMemberRow,
  waitForException,
  waitForPush,
  waitUntil,
} from './helpers';

describe('Realtime messaging (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  /** Emits send.message and resolves with the sender's own copy of it. */
  const send = (
    socket: ClientSocket,
    payload: Record<string, any>,
  ): Promise<Message> => {
    const marker = payload.content || payload.media?.[0]?.name;
    const own = waitForEvent<Message>(
      socket,
      'message.new',
      (m) =>
        m.conversationId === payload.conversationId &&
        (m.content === marker || m.media?.[0]?.name === marker),
    );
    socket.emit('send.message', payload);
    return own;
  };

  /** Joins the conversation room and waits until the server put the socket in it. */
  const join = async (
    socket: ClientSocket,
    conversationId: string,
    userId: string,
  ) => {
    socket.emit('join.conversation', { conversationId });
    await waitUntil(async () =>
      (await gatewayOf(t).server.in(`conv:${conversationId}`).fetchSockets())
        .map((s) => s.data.userId)
        .includes(userId),
    );
  };

  const pushFor = (messageId: string) =>
    waitForPush(t, (job) => job.data.metadata?.messageId === messageId);
  const noPushFor = (messageId: string) =>
    expectNoPush(t, (job) => job.data.metadata?.messageId === messageId);
  const messageCount = (conversationId: string) =>
    t.dataSource.getRepository(Message).count({ where: { conversationId } });

  describe('direct messages', () => {
    it('delivers to both participants, stores it and queues a push', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const aSocket = await connectReady(t, a);
      const bSocket = await connectReady(t, b);

      const received = waitForEvent<Message>(
        bSocket,
        'message.new',
        (m) => m.conversationId === dm.id,
      );
      const own = await send(aSocket, {
        conversationId: dm.id,
        content: 'hello there',
      });
      const theirs = await received;

      expect(theirs).toMatchObject({
        id: own.id,
        senderId: a.id,
        content: 'hello there',
        isRead: false,
        isMarkdown: false,
        readBy: [],
      });
      expect(await messageRow(t, own.id)).toMatchObject({
        conversationId: dm.id,
        senderId: a.id,
        content: 'hello there',
      });
      const job = await pushFor(own.id);
      expect(job.data).toEqual({
        title: a.displayName,
        body: 'hello there',
        recipients: [`${b.id}:${b.deviceId}`],
        metadata: {
          message: 'hello there',
          conversationId: dm.id,
          messageId: own.id,
          senderId: a.id,
          senderName: a.displayName,
          isDm: 'true',
          groupId: '',
          groupName: '',
          channelName: '',
          isMention: false,
        },
      });
    });

    it('sends threaded markdown replies with their parent', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const aSocket = await connectReady(t, a);
      const parent = await send(aSocket, {
        conversationId: dm.id,
        content: 'parent',
      });

      const reply = await send(aSocket, {
        conversationId: dm.id,
        content: '**reply**',
        parentId: parent.id,
        isMarkdown: true,
      });

      expect(reply).toMatchObject({
        parentId: parent.id,
        isMarkdown: true,
        parentMessage: expect.objectContaining({
          id: parent.id,
          content: 'parent',
        }),
      });
    });

    it('rejects an unknown conversation', async () => {
      const a = await createUser(t);
      const socket = await connectReady(t, a);
      const conversationId = randomUUID();

      const error = waitForException(socket, 'send.message');
      socket.emit('send.message', { conversationId, content: 'void' });

      expect(await error).toMatchObject({
        status: 'error',
        cause: { pattern: 'send.message', data: { conversationId } },
      });
    });

    it('refuses to deliver once the participants are no longer friends', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      await unfriend(t, a, b);
      const aSocket = await connectReady(t, a);
      const bSocket = await connectReady(t, b);

      const error = waitForException(aSocket, 'send.message');
      const nothing = expectNoEvent(bSocket, 'message.new');
      aSocket.emit('send.message', { conversationId: dm.id, content: 'hey' });

      await error;
      await nothing;
      expect(await messageCount(dm.id)).toBe(0);
    });

    it('does not let an outsider post into a DM', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const outsider = await createUser(t);
      const dm = await createDm(t, a, b);
      const socket = await connectReady(t, outsider);

      const error = waitForException(socket, 'send.message');
      socket.emit('send.message', { conversationId: dm.id, content: 'spam' });

      await error;
      expect(await messageCount(dm.id)).toBe(0);
    });

    it("does not let a friend of one participant post into the other's DM", async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const outsider = await createUser(t);
      const dm = await createDm(t, a, b);
      await befriend(t, outsider, a);
      const socket = await connectReady(t, outsider);

      const error = waitForException(socket, 'send.message');
      socket.emit('send.message', { conversationId: dm.id, content: 'spam' });

      await error;
      expect(await messageCount(dm.id)).toBe(0);
    });

    it('allows notes to self without queuing a push', async () => {
      const a = await createUser(t);
      const notes = data(
        await api(t, 'post', '/chat/conversations', a, {
          userIds: [a.id],
        }).expect(201),
      );
      const socket = await connectReady(t, a);

      const message = await send(socket, {
        conversationId: notes.id,
        content: 'remember the milk',
      });

      expect(message.senderId).toBe(a.id);
      await noPushFor(message.id);
    });
  });

  describe('read receipts on send', () => {
    const setup = async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const aSocket = await connectReady(t, a);
      const bSocket = await connectReady(t, b);
      await join(bSocket, dm.id, b.id);
      return { a, b, dm, aSocket, bSocket };
    };

    it('marks the message read by a recipient who has the conversation open', async () => {
      const { b, dm, aSocket } = await setup();

      const read = waitForEvent(
        aSocket,
        'messages.read',
        (p) => p.conversationId === dm.id && p.readBy === b.id,
      );
      const message = await send(aSocket, {
        conversationId: dm.id,
        content: 'seen?',
      });

      expect(message.isRead).toBe(true);
      expect(message.readBy).toEqual([
        { userId: b.id, name: `@${b.username}`, readAt: expect.any(String) },
      ]);
      expect(await read).toEqual({
        conversationId: dm.id,
        readBy: b.id,
        readByName: `@${b.username}`,
      });
      expect(await receiptsOf(t, message.id)).toEqual([
        expect.objectContaining({ userId: b.id }),
      ]);
    });

    it('leaves the message unread while the recipient is away', async () => {
      const { b, dm, aSocket, bSocket } = await setup();
      const ack = waitForEvent(bSocket, 'user.status.ack');
      bSocket.emit('user.status.update', { status: 'away' });
      await ack;

      const noRead = expectNoEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      const message = await send(aSocket, {
        conversationId: dm.id,
        content: 'are you there',
      });

      expect(message.isRead).toBe(false);
      expect(message.readBy).toEqual([]);
      await noRead;
    });

    it('treats a recipient with no or unreadable presence as active', async () => {
      const { b, dm, aSocket } = await setup();
      const client = t.redis.getClient();

      await client.hdel('presence:status', b.id);
      const first = await send(aSocket, {
        conversationId: dm.id,
        content: 'no presence',
      });
      await client.hset('presence:status', b.id, '{corrupt');
      const second = await send(aSocket, {
        conversationId: dm.id,
        content: 'bad presence',
      });

      expect(first.isRead).toBe(true);
      expect(second.isRead).toBe(true);
    });

    it('still delivers when the reader profile cannot be loaded for the receipt event', async () => {
      const { b, dm, aSocket } = await setup();
      const users = t.app.get(UsersService);
      const real = users.findById.bind(users);
      let readerLookups = 0;
      jest
        .spyOn(users, 'findById')
        .mockImplementation(async (id: string, bypass?: boolean) => {
          if (id === b.id && bypass) {
            readerLookups += 1;
            if (readerLookups === 2) {
              throw new Error('profile lookup failed');
            }
          }
          return real(id, bypass);
        });

      const noRead = expectNoEvent(
        aSocket,
        'messages.read',
        (p) => p.readBy === b.id,
      );
      const message = await send(aSocket, {
        conversationId: dm.id,
        content: 'receipt lookup fails',
      });

      expect(message.isRead).toBe(true);
      await noRead;
    });

    it('hides a ghost admin reading a channel', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await createGroupWithChannel(t, owner, [
        ghost,
      ]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const ownerSocket = await connectReady(t, owner);
      const ghostSocket = await connectReady(t, ghost);
      await join(ghostSocket, channel.id, ghost.id);

      const noRead = expectNoEvent(
        ownerSocket,
        'messages.read',
        (p) => p.readBy === ghost.id,
      );
      const message = await send(ownerSocket, {
        conversationId: channel.id,
        content: 'who is lurking',
      });

      expect(message.isRead).toBe(true);
      expect(message.readBy).toEqual([]);
      await noRead;
      expect(await receiptsOf(t, message.id)).toHaveLength(1);
    });
  });

  describe('push notifications for DMs', () => {
    const dmPair = async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const socket = await connectReady(t, a);
      return { a, b, dm, socket };
    };

    it('respects a recipient who turned notifications off', async () => {
      const { b, dm, socket } = await dmPair();
      await updateUserRow(t, b.id, { notificationsEnabled: false });

      const message = await send(socket, {
        conversationId: dm.id,
        content: 'x',
      });

      await noPushFor(message.id);
    });

    it('respects a recipient who turned DM notifications off', async () => {
      const { b, dm, socket } = await dmPair();
      await updateUserRow(t, b.id, { notificationsDmEnabled: false });

      const message = await send(socket, {
        conversationId: dm.id,
        content: 'y',
      });

      await noPushFor(message.id);
    });

    it('targets only devices with notifications enabled', async () => {
      const { b, dm, socket } = await dmPair();
      await updateUserRow(t, b.id, {
        loggedInDevices: devicesJson(
          { deviceId: 'phone' },
          { deviceId: 'laptop', notificationsEnabled: false },
          { deviceId: 'tablet', notificationsEnabled: true },
        ),
      });

      const message = await send(socket, {
        conversationId: dm.id,
        content: 'z',
      });

      expect((await pushFor(message.id)).data.recipients).toEqual([
        `${b.id}:phone`,
        `${b.id}:tablet`,
      ]);
    });

    it('falls back to the user id when the device list is missing or unreadable', async () => {
      const { b, dm, socket } = await dmPair();

      await updateUserRow(t, b.id, { loggedInDevices: null as never });
      const first = await send(socket, { conversationId: dm.id, content: '1' });
      expect((await pushFor(first.id)).data.recipients).toEqual([b.id]);

      await updateUserRow(t, b.id, { loggedInDevices: 'not json' });
      const second = await send(socket, {
        conversationId: dm.id,
        content: '2',
      });
      expect((await pushFor(second.id)).data.recipients).toEqual([b.id]);
    });

    it('describes attachments when there is no text', async () => {
      const { dm, socket } = await dmPair();
      const media = (name: string, type?: string) => [
        { name, url: `https://cdn.test/${name}`, type, size: 10 },
      ];

      const photo = await send(socket, {
        conversationId: dm.id,
        content: '',
        media: media('a.png', 'image/png'),
      });
      const video = await send(socket, {
        conversationId: dm.id,
        content: '',
        media: media('b.mp4', 'video/mp4'),
      });
      const file = await send(socket, {
        conversationId: dm.id,
        content: '',
        media: media('c.pdf', 'application/pdf'),
      });
      const untyped = await send(socket, {
        conversationId: dm.id,
        content: '',
        media: media('d.bin'),
      });

      expect((await pushFor(photo.id)).data.body).toBe('📷 Photo');
      expect((await pushFor(video.id)).data.body).toBe('🎥 Video');
      expect((await pushFor(file.id)).data.body).toBe('📁 Attachment');
      expect((await pushFor(untyped.id)).data.body).toBe('📁 Attachment');
    });

    it('describes an empty message as an attachment', async () => {
      const { a, b, dm, socket } = await dmPair();
      const received = waitForEvent<Message>(
        socket,
        'message.new',
        (m) => m.conversationId === dm.id,
      );
      socket.emit('send.message', { conversationId: dm.id, content: '' });
      const message = await received;

      expect((await pushFor(message.id)).data).toMatchObject({
        title: a.displayName,
        body: '📁 Attachment',
        recipients: [`${b.id}:${b.deviceId}`],
      });
    });

    it('names the sender after their email when their profile cannot be loaded', async () => {
      const { a, dm, socket } = await dmPair();
      const users = t.app.get(UsersService);
      const real = users.findById.bind(users);
      jest
        .spyOn(users, 'findById')
        .mockImplementation(async (id: string, bypass?: boolean) => {
          if (id === a.id && !bypass) {
            throw new Error('profile lookup failed');
          }
          return real(id, bypass);
        });

      const message = await send(socket, {
        conversationId: dm.id,
        content: 'who am i',
      });

      const job = await pushFor(message.id);
      expect(job.data.title).toBe(a.email.split('@')[0]);
      expect(job.data.metadata.senderName).toBe(a.email.split('@')[0]);
    });

    it('skips a recipient whose profile cannot be loaded', async () => {
      const { b, dm, socket } = await dmPair();
      const users = t.app.get(UsersService);
      const real = users.findById.bind(users);
      jest
        .spyOn(users, 'findById')
        .mockImplementation(async (id: string, bypass?: boolean) => {
          if (id === b.id && !bypass) {
            throw new Error('profile lookup failed');
          }
          return real(id, bypass);
        });

      const message = await send(socket, {
        conversationId: dm.id,
        content: 'nobody to tell',
      });

      await noPushFor(message.id);
    });

    it('still delivers the message when the push cannot be queued', async () => {
      const { dm, socket } = await dmPair();
      const queue = (gatewayOf(t) as any).notificationsQueue as Queue;
      const add = jest
        .spyOn(queue, 'add')
        .mockRejectedValueOnce(new Error('redis down'));

      const message = await send(socket, {
        conversationId: dm.id,
        content: 'queue is down',
      });

      expect(message.content).toBe('queue is down');
      await waitUntil(() => add.mock.calls.length > 0);
    });
  });

  describe('group channels', () => {
    let seq = 0;
    const named = async (prefix: string) => {
      seq += 1;
      return createUser(t, {
        prefix,
        displayName: `${prefix} person${seq}`,
      });
    };

    it('delivers to every member who can read the channel and queues one push', async () => {
      const owner = await named('owner');
      const b = await named('bee');
      const c = await named('sea');
      const { group, channel } = await createGroupWithChannel(t, owner, [b, c]);
      const ownerSocket = await connectReady(t, owner);
      const bSocket = await connectReady(t, b);
      const cSocket = await connectReady(t, c);

      const toB = waitForEvent(
        bSocket,
        'message.new',
        (m) => m.conversationId === channel.id,
      );
      const toC = waitForEvent(
        cSocket,
        'message.new',
        (m) => m.conversationId === channel.id,
      );
      const message = await send(ownerSocket, {
        conversationId: channel.id,
        content: 'welcome all',
      });
      await Promise.all([toB, toC]);

      const job = await pushFor(message.id);
      expect(job.data.title).toBe(
        `${owner.displayName} at ${channel.name}, ${group.name}`,
      );
      expect(job.data.recipients.sort()).toEqual(
        [`${b.id}:${b.deviceId}`, `${c.id}:${c.deviceId}`].sort(),
      );
      expect(job.data.metadata).toMatchObject({
        isDm: 'false',
        groupId: group.id,
        groupName: group.name,
        channelName: channel.name,
        isMention: false,
      });
    });

    it('requires the send_messages permission, which a role can grant', async () => {
      const owner = await named('owner');
      const member = await named('member');
      const { group, channel } = await createGroupWithChannel(t, owner, [
        member,
      ]);
      const socket = await connectReady(t, member);

      const denied = waitForException(socket, 'send.message');
      socket.emit('send.message', {
        conversationId: channel.id,
        content: 'can I talk?',
      });
      await denied;
      expect(await messageCount(channel.id)).toBe(0);

      const role = data(
        await api(t, 'post', `/groups/${group.id}/roles`, owner, {
          name: 'Talker',
          permissions: ['send_messages'],
        }).expect(201),
      );
      await api(
        t,
        'post',
        `/groups/${group.id}/members/${member.id}/roles`,
        owner,
        {
          roleIds: [role.id],
        },
      ).expect(201);

      const message = await send(socket, {
        conversationId: channel.id,
        content: 'now I can',
      });
      expect(message.senderId).toBe(member.id);
    });

    it('rejects users outside the group', async () => {
      const owner = await named('owner');
      const outsider = await named('outsider');
      const { channel } = await createGroupWithChannel(t, owner);
      const socket = await connectReady(t, outsider);

      const denied = waitForException(socket, 'send.message');
      socket.emit('send.message', {
        conversationId: channel.id,
        content: 'hi',
      });

      await denied;
      expect(await messageCount(channel.id)).toBe(0);
    });

    it('hides the channel from members it is hidden from', async () => {
      const owner = await named('owner');
      const hidden = await named('hidden');
      const visible = await named('visible');
      const { group, channel } = await createGroupWithChannel(
        t,
        owner,
        [hidden, visible],
        { hiddenFromUserIds: [hidden.id] },
      );
      await grant(t, group.id, hidden.id, ['send_messages']);
      const ownerSocket = await connectReady(t, owner);
      const hiddenSocket = await connectReady(t, hidden);

      const denied = waitForException(hiddenSocket, 'send.message');
      hiddenSocket.emit('send.message', {
        conversationId: channel.id,
        content: 'let me in',
      });
      await denied;

      const nothing = expectNoEvent(hiddenSocket, 'message.new');
      const message = await send(ownerSocket, {
        conversationId: channel.id,
        content: 'secret plans',
      });
      await nothing;
      expect((await pushFor(message.id)).data.recipients).toEqual([
        `${visible.id}:${visible.deviceId}`,
      ]);
    });

    it('lets only privileged members write to a read-only channel', async () => {
      const owner = await named('owner');
      const member = await named('member');
      const { group, channel } = await createGroupWithChannel(
        t,
        owner,
        [member],
        { isReadOnly: true },
      );
      await grant(t, group.id, member.id, ['send_messages']);
      const memberSocket = await connectReady(t, member);
      const ownerSocket = await connectReady(t, owner);

      const denied = waitForException(memberSocket, 'send.message');
      memberSocket.emit('send.message', {
        conversationId: channel.id,
        content: 'nope',
      });
      await denied;

      const message = await send(ownerSocket, {
        conversationId: channel.id,
        content: 'announcement',
      });
      expect(message.senderId).toBe(owner.id);
    });

    it('requires attach_files to send media', async () => {
      const owner = await named('owner');
      const member = await named('member');
      const { group, channel } = await createGroupWithChannel(t, owner, [
        member,
      ]);
      await grant(t, group.id, member.id, ['send_messages']);
      const socket = await connectReady(t, member);
      const media = [
        {
          name: 'cat.png',
          url: 'https://cdn.test/cat.png',
          type: 'image/png',
          size: 3,
        },
      ];

      const denied = waitForException(socket, 'send.message');
      socket.emit('send.message', {
        conversationId: channel.id,
        content: 'look',
        media,
      });
      await denied;

      await grant(t, group.id, member.id, ['send_messages', 'attach_files']);
      const message = await send(socket, {
        conversationId: channel.id,
        content: 'look again',
        media,
      });
      expect(message.media).toEqual(media);
    });

    it('queues no push for a channel with notifications off', async () => {
      const owner = await named('owner');
      const b = await named('bee');
      const { channel } = await createGroupWithChannel(t, owner, [b], {
        notificationSetting: 'none',
      });
      const socket = await connectReady(t, owner);

      const message = await send(socket, {
        conversationId: channel.id,
        content: '@everyone quiet please',
      });

      await noPushFor(message.id);
    });

    it('notifies only mentioned members in a mention-only channel', async () => {
      const owner = await named('owner');
      const byUsername = await named('uname');
      const byDisplayName = await named('dname');
      const byEmail = await named('email');
      const ignored = await named('ignored');
      const { channel } = await createGroupWithChannel(
        t,
        owner,
        [byUsername, byDisplayName, byEmail, ignored],
        { notificationSetting: 'mention' },
      );
      await updateUserRow(t, byEmail.id, { username: null as never });
      await updateUserRow(t, byDisplayName.id, { username: null as never });
      const socket = await connectReady(t, owner);

      const message = await send(socket, {
        conversationId: channel.id,
        content: `ping @${byUsername.username.toUpperCase()} @${byDisplayName.displayName} @${byEmail.email.split('@')[0]}`,
      });

      const job = await pushFor(message.id);
      expect(job.data.recipients.sort()).toEqual(
        [byUsername, byDisplayName, byEmail]
          .map((u) => `${u.id}:${u.deviceId}`)
          .sort(),
      );
      expect(job.data.metadata.isMention).toBe(true);

      const everyone = await send(socket, {
        conversationId: channel.id,
        content: 'hey @everyone',
      });
      expect((await pushFor(everyone.id)).data.recipients).toHaveLength(4);

      const nobody = await send(socket, {
        conversationId: channel.id,
        content: 'no mentions here',
      });
      await noPushFor(nobody.id);
    });

    it('applies group and account level notification preferences', async () => {
      const owner = await named('owner');
      const groupMuted = await named('gmuted');
      const groupMention = await named('gmention');
      const groupsOff = await named('groupsoff');
      const prefNone = await named('prefnone');
      const prefMention = await named('prefmention');
      const everything = await named('everything');
      const { group, channel } = await createGroupWithChannel(t, owner, [
        groupMuted,
        groupMention,
        groupsOff,
        prefNone,
        prefMention,
        everything,
      ]);
      await updateMemberRow(t, group.id, groupMuted.id, {
        notificationPref: 'none',
      });
      await updateMemberRow(t, group.id, groupMention.id, {
        notificationPref: 'mention',
      });
      await updateUserRow(t, groupsOff.id, {
        notificationsGroupEnabled: false,
      });
      await updateUserRow(t, prefNone.id, { groupNotificationPref: 'none' });
      await updateUserRow(t, prefMention.id, {
        groupNotificationPref: 'mention',
      });
      const socket = await connectReady(t, owner);

      const plain = await send(socket, {
        conversationId: channel.id,
        content: `hello @${everything.username}`,
      });
      const plainJob = await pushFor(plain.id);
      expect(plainJob.data.recipients).toEqual([
        `${everything.id}:${everything.deviceId}`,
      ]);
      expect(plainJob.data.metadata.isMention).toBe(true);

      const mention = await send(socket, {
        conversationId: channel.id,
        content: `@${groupMention.username} @${prefMention.username} @${groupMuted.username}`,
      });
      expect((await pushFor(mention.id)).data.recipients.sort()).toEqual(
        [groupMention, prefMention, everything]
          .map((u) => `${u.id}:${u.deviceId}`)
          .sort(),
      );
    });

    it('falls back to a generic group name when the group cannot be loaded', async () => {
      const owner = await named('owner');
      const b = await named('bee');
      const { channel } = await createGroupWithChannel(t, owner, [b]);
      const socket = await connectReady(t, owner);
      jest
        .spyOn(t.app.get(GroupsService), 'getGroup')
        .mockRejectedValueOnce(new Error('db down'));

      const message = await send(socket, {
        conversationId: channel.id,
        content: 'where am i',
      });

      const job = await pushFor(message.id);
      expect(job.data.title).toBe(
        `${owner.displayName} at ${channel.name}, Group`,
      );
      expect(job.data.metadata.groupName).toBe('Group');
    });
  });
});
