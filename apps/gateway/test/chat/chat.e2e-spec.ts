import {
  Conversation,
  ConversationMember,
  Message,
  ReadReceipt,
} from '@chat-app/database';
import { ERROR_DEFINITIONS, ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, updateUserRow } from '../utils/users';
import {
  closeSockets,
  connectReady,
  createDm,
  createGroupWithChannel,
  insertMessage,
  shutdown,
  updateMemberRow,
} from '../realtime/helpers';

const BUCKET = 'http://bucket.e2e.invalid';

describe('Chat REST API (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  const membersOf = async (conversationId: string) =>
    (
      await t.dataSource
        .getRepository(ConversationMember)
        .find({ where: { conversationId } })
    )
      .map((m) => m.userId)
      .sort();

  const addReceipt = (messageId: string, userId: string) =>
    t.dataSource.getRepository(ReadReceipt).save({ messageId, userId });

  describe('authentication', () => {
    it.each([
      ['post', '/chat/conversations'],
      ['get', '/chat/conversations'],
      ['get', `/chat/conversations/${randomUUID()}/messages`],
      ['delete', `/chat/conversations/${randomUUID()}`],
    ] as const)('%s %s requires a session', async (method, path) => {
      const res = await api(t, method, path).expect(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /chat/conversations', () => {
    it('opens a DM between friends', async () => {
      const a = await createUser(t);
      const b = await createUser(t);

      const dm = await createDm(t, a, b);

      expect(dm).toMatchObject({ id: expect.any(String), type: 'dm' });
      expect(await membersOf(dm.id)).toEqual([a.id, b.id].sort());
    });

    it('returns the existing DM instead of opening a second one', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);

      const again = data(
        await api(t, 'post', '/chat/conversations', b, {
          userIds: [b.id, a.id],
        }).expect(201),
      );

      expect(again.id).toBe(dm.id);
      expect(
        await t.dataSource.getRepository(ConversationMember).count({
          where: { userId: a.id },
        }),
      ).toBe(1);
    });

    it('ignores shared channels and larger conversations when looking for a DM', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const c = await createUser(t);
      const { channel } = await createGroupWithChannel(t, a, [b]);
      const trio = data(
        await api(t, 'post', '/chat/conversations', a, {
          userIds: [a.id, b.id, c.id],
        }).expect(201),
      );

      const dm = await createDm(t, a, b);

      expect([channel.id, trio.id]).not.toContain(dm.id);
      expect(await membersOf(dm.id)).toEqual([a.id, b.id].sort());
    });

    it('refuses a DM between users who are not friends', async () => {
      const a = await createUser(t);
      const b = await createUser(t);

      const res = await api(t, 'post', '/chat/conversations', a, {
        userIds: [a.id, b.id],
      }).expect(ERROR_DEFINITIONS[ErrorCodes.DM_FRIENDS_ONLY].statusCode);

      expect(res.body).toMatchObject({
        success: false,
        errorCode: ErrorCodes.DM_FRIENDS_ONLY,
      });
    });

    it('creates multi-person conversations without the friends check', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const c = await createUser(t);

      const res = await api(t, 'post', '/chat/conversations', a, {
        userIds: [a.id, b.id, c.id],
      }).expect(201);

      expect(await membersOf(data(res).id)).toEqual([a.id, b.id, c.id].sort());
    });
  });

  describe('GET /chat/conversations', () => {
    it('is empty for a user without conversations', async () => {
      const user = await createUser(t);

      const res = await api(t, 'get', '/chat/conversations', user).expect(200);

      expect(data(res)).toEqual([]);
    });

    it('lists DMs with participants, the last message and the retention policy', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      await createGroupWithChannel(t, a, [b]);
      await updateUserRow(t, b.id, {
        retentionMediaDays: 60,
        retentionMessageDays: 0,
      });
      await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'older',
        createdAt: new Date(Date.now() - 60_000),
      });
      const latest = await insertMessage(t, {
        conversationId: dm.id,
        senderId: b.id,
        content: 'newest',
      });

      const list = data(
        await api(t, 'get', '/chat/conversations', a).expect(200),
      );

      expect(list).toHaveLength(1);
      const [convo] = list;
      expect(convo).toMatchObject({
        id: dm.id,
        type: 'dm',
        retentionPolicy: {
          mediaDays: 60,
          messageDays: null,
          myMediaDays: 30,
          peerMediaDays: 60,
          myMessageDays: 90,
          peerMessageDays: 0,
        },
        lastMessage: {
          id: latest.id,
          senderId: b.id,
          content: 'newest',
          isRead: false,
        },
      });
      expect(convo.members).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            userId: b.id,
            user: expect.objectContaining({
              id: b.id,
              username: b.username,
              displayName: b.displayName,
            }),
          }),
        ]),
      );
    });

    it('treats a conversation with yourself as its own peer', async () => {
      const a = await createUser(t);
      await updateUserRow(t, a.id, { retentionMediaDays: 0 });
      await api(t, 'post', '/chat/conversations', a, {
        userIds: [a.id],
      }).expect(201);

      const [notes] = data(
        await api(t, 'get', '/chat/conversations', a).expect(200),
      );

      expect(notes.lastMessage).toBeNull();
      expect(notes.retentionPolicy).toEqual({
        mediaDays: null,
        messageDays: 90,
        myMediaDays: 0,
        peerMediaDays: 0,
        myMessageDays: 90,
        peerMessageDays: 90,
      });
    });
  });

  describe('GET /chat/conversations/:id/messages', () => {
    it('pages through messages newest first with read receipts and parents', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const base = Date.now() - 10_000;
      const first = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'one',
        createdAt: new Date(base),
      });
      const second = await insertMessage(t, {
        conversationId: dm.id,
        senderId: b.id,
        content: 'two',
        parentId: first.id,
        createdAt: new Date(base + 1000),
      });
      const third = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'three',
        createdAt: new Date(base + 2000),
      });
      await addReceipt(first.id, b.id);
      await updateUserRow(t, b.id, { username: null as never });
      await addReceipt(third.id, b.id);

      const all = data(
        await api(t, 'get', `/chat/conversations/${dm.id}/messages`, a).expect(
          200,
        ),
      );
      expect(all.map((m: Message) => m.content)).toEqual([
        'three',
        'two',
        'one',
      ]);
      expect(all[1]).toMatchObject({
        id: second.id,
        parentMessage: expect.objectContaining({ id: first.id }),
        readBy: [],
      });
      expect(all[0].readBy).toEqual([
        {
          userId: b.id,
          name: `@${b.email.split('@')[0]}`,
          readAt: expect.any(String),
        },
      ]);

      const page = data(
        await api(
          t,
          'get',
          `/chat/conversations/${dm.id}/messages?limit=1&offset=1`,
          a,
        ).expect(200),
      );
      expect(page.map((m: Message) => m.id)).toEqual([second.id]);
    });

    it('names readers by username when they have one', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });
      await addReceipt(message.id, b.id);

      const [fetched] = data(
        await api(t, 'get', `/chat/conversations/${dm.id}/messages`, a).expect(
          200,
        ),
      );

      expect(fetched.readBy).toEqual([
        expect.objectContaining({ userId: b.id, name: `@${b.username}` }),
      ]);
    });

    it('hides receipts of ghost admins in channels', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const reader = await createUser(t);
      const { group, channel } = await createGroupWithChannel(t, owner, [
        ghost,
        reader,
      ]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const message = await insertMessage(t, {
        conversationId: channel.id,
        senderId: owner.id,
      });
      await addReceipt(message.id, ghost.id);
      await addReceipt(message.id, reader.id);

      const [fetched] = data(
        await api(
          t,
          'get',
          `/chat/conversations/${channel.id}/messages`,
          owner,
        ).expect(200),
      );

      expect(fetched.readBy.map((r: { userId: string }) => r.userId)).toEqual([
        reader.id,
      ]);
    });

    it('returns an empty page for a conversation without messages', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);

      const res = await api(
        t,
        'get',
        `/chat/conversations/${dm.id}/messages`,
        a,
      ).expect(200);

      expect(data(res)).toEqual([]);
    });

    it("refuses to show a conversation's history to outsiders", async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const outsider = await createUser(t);
      const dm = await createDm(t, a, b);
      await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'private',
      });

      const res = await api(
        t,
        'get',
        `/chat/conversations/${dm.id}/messages`,
        outsider,
      );

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe(ErrorCodes.CONVERSATION_ACCESS_DENIED);
    });

    it('answers 404 for an unknown conversation', async () => {
      const a = await createUser(t);

      const res = await api(
        t,
        'get',
        `/chat/conversations/${randomUUID()}/messages`,
        a,
      );

      expect(res.status).toBe(404);
      expect(res.body.errorCode).toBe(ErrorCodes.CONVERSATION_NOT_FOUND);
    });

    it('applies channel permissions to group history', async () => {
      const owner = await createUser(t);
      const member = await createUser(t);
      const hidden = await createUser(t);
      const { channel } = await createGroupWithChannel(
        t,
        owner,
        [member, hidden],
        { hiddenFromUserIds: [hidden.id] },
      );

      await api(
        t,
        'get',
        `/chat/conversations/${channel.id}/messages`,
        member,
      ).expect(200);
      const res = await api(
        t,
        'get',
        `/chat/conversations/${channel.id}/messages`,
        hidden,
      );

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe(ErrorCodes.CHANNEL_ACCESS_DENIED);
    });
  });

  describe('DELETE /chat/conversations/:id', () => {
    it('wipes the conversation and tells every participant who deleted it', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(new Response(null, { status: 204 }));
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const chatMedia = Array.from({ length: 21 }, (_, i) => ({
        name: `f${i}.png`,
        url: `${BUCKET}/storage/chat/f${i}.png`,
        type: 'image/png',
        size: 1,
      }));
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        media: chatMedia as never,
      });
      await insertMessage(t, {
        conversationId: dm.id,
        senderId: b.id,
        media: [
          {
            name: 'v.mp4',
            url: `${BUCKET}/storage/videos/v.mp4`,
            thumbnailUrl: `${BUCKET}/storage/chat/v_thumb.png`,
            type: 'video/mp4',
            size: 1,
          },
          {
            name: 'ext',
            url: 'https://cdn.test/storage/x/y.png',
            type: 'x',
            size: 1,
          },
          { name: 'flat', url: `${BUCKET}/storage/flat`, type: 'x', size: 1 },
          { name: 'none', url: '', type: 'x', size: 1 },
        ] as never,
      });
      await insertMessage(t, { conversationId: dm.id, senderId: b.id });
      await addReceipt(message.id, b.id);
      const bSocket = await connectReady(t, b);

      const notice = waitForEvent(bSocket, 'conversation.deleted');
      const res = await api(
        t,
        'delete',
        `/chat/conversations/${dm.id}`,
        a,
      ).expect(200);

      expect(data(res)).toEqual({ success: true });
      expect(await notice).toEqual({
        conversationId: dm.id,
        deletedBy: a.displayName,
        deletedById: a.id,
      });
      expect(
        await t.dataSource
          .getRepository(Conversation)
          .findOne({ where: { id: dm.id } }),
      ).toBeNull();
      expect(await membersOf(dm.id)).toEqual([]);
      expect(
        await t.dataSource
          .getRepository(Message)
          .count({ where: { conversationId: dm.id } }),
      ).toBe(0);

      const batches = fetchSpy.mock.calls.map(([url, init]) => {
        expect(url).toBe(`${BUCKET}/files`);
        expect(init?.method).toBe('DELETE');
        return JSON.parse(String(init?.body));
      });
      const chatNames = batches
        .filter((batch) => batch.bucket === 'chat')
        .map((batch) => batch.names.length);
      expect(chatNames).toEqual([20, 2]);
      expect(
        batches
          .flatMap((batch) =>
            batch.names.map((n: string) => `${batch.bucket}/${n}`),
          )
          .sort(),
      ).toEqual(
        [
          ...chatMedia.map((m) => `chat/${m.name}`),
          'chat/v_thumb.png',
          'videos/v.mp4',
        ].sort(),
      );
    });

    it('names the deleter after their email when they have no display name', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      await updateUserRow(t, a.id, { displayName: null as never });
      const bSocket = await connectReady(t, b);

      const notice = waitForEvent(bSocket, 'conversation.deleted');
      await api(t, 'delete', `/chat/conversations/${dm.id}`, a).expect(200);

      expect((await notice).deletedBy).toBe(a.email.split('@')[0]);
    });

    it('still deletes the conversation when the bucket is unreachable', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
      const consoleError = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        media: [
          {
            name: 'x',
            url: `${BUCKET}/storage/chat/x.png`,
            type: 'image/png',
            size: 1,
          },
        ] as never,
      });

      await api(t, 'delete', `/chat/conversations/${dm.id}`, a).expect(200);

      expect(consoleError).toHaveBeenCalled();
      expect(
        await t.dataSource
          .getRepository(Conversation)
          .findOne({ where: { id: dm.id } }),
      ).toBeNull();
    });

    it('refuses to let outsiders delete a conversation', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const outsider = await createUser(t);
      const dm = await createDm(t, a, b);

      const res = await api(
        t,
        'delete',
        `/chat/conversations/${dm.id}`,
        outsider,
      );

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe(ErrorCodes.CONVERSATION_ACCESS_DENIED);
      expect(
        await t.dataSource
          .getRepository(Conversation)
          .findOne({ where: { id: dm.id } }),
      ).not.toBeNull();
    });

    it('leaves deleting a group channel to members who manage channels', async () => {
      const owner = await createUser(t);
      const member = await createUser(t);
      const { channel } = await createGroupWithChannel(t, owner, [member]);
      const channels = t.dataSource.getRepository(Conversation);

      const res = await api(
        t,
        'delete',
        `/chat/conversations/${channel.id}`,
        member,
      );

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe(ErrorCodes.FORBIDDEN);
      expect(
        await channels.findOne({ where: { id: channel.id } }),
      ).not.toBeNull();

      await api(t, 'delete', `/chat/conversations/${channel.id}`, owner).expect(
        200,
      );
      expect(await channels.findOne({ where: { id: channel.id } })).toBeNull();
    });
  });
});
