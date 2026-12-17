import { Message } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { ChatService } from '../../src/app/chat/services/chat.service';
import { expectNoEvent, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';

import {
  closeSockets,
  connectReady,
  createDm,
  createGroupWithChannel,
  grant,
  insertMessage,
  messageRow,
  shutdown,
  waitForException,
} from './helpers';

const BUCKET = 'http://bucket.e2e.invalid';

describe('Realtime message actions (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  /** Stubs the storage bucket and records the DELETE calls it receives. */
  const stubBucket = () =>
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));

  const dmPair = async () => {
    const a = await createUser(t);
    const b = await createUser(t);
    const dm = await createDm(t, a, b);
    const aSocket = await connectReady(t, a);
    const bSocket = await connectReady(t, b);
    return { a, b, dm, aSocket, bSocket };
  };

  describe('edit.message', () => {
    it('updates the text and broadcasts it to every participant', async () => {
      const { a, dm, aSocket, bSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'first draft',
      });

      const theirs = waitForEvent<Message>(
        bSocket,
        'message.updated',
        (m) => m.id === message.id,
      );
      const own = waitForEvent<Message>(
        aSocket,
        'message.updated',
        (m) => m.id === message.id,
      );
      aSocket.emit('edit.message', {
        messageId: message.id,
        conversationId: dm.id,
        content: '  final text  ',
      });

      expect(await theirs).toMatchObject({
        content: 'final text',
        isEdited: true,
        editedAt: expect.any(String),
      });
      await own;
      expect(await messageRow(t, message.id)).toMatchObject({
        content: 'final text',
        isEdited: true,
      });
    });

    it.each([
      ['empty text', { content: '   ' }],
      ['missing text', { content: undefined }],
    ])('rejects %s', async (_label, override) => {
      const { a, dm, aSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'keep me',
      });

      const error = waitForException(aSocket, 'edit.message');
      aSocket.emit('edit.message', {
        messageId: message.id,
        conversationId: dm.id,
        ...override,
      });

      await error;
      expect((await messageRow(t, message.id))?.content).toBe('keep me');
    });

    it('rejects an unknown message', async () => {
      const { dm, aSocket } = await dmPair();

      const error = waitForException(aSocket, 'edit.message');
      aSocket.emit('edit.message', {
        messageId: randomUUID(),
        conversationId: dm.id,
        content: 'ghost',
      });

      await error;
    });

    it("rejects editing someone else's message", async () => {
      const { a, dm, bSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'mine',
      });

      const error = waitForException(bSocket, 'edit.message');
      bSocket.emit('edit.message', {
        messageId: message.id,
        conversationId: dm.id,
        content: 'hijacked',
      });

      await error;
      expect((await messageRow(t, message.id))?.content).toBe('mine');
    });

    it('rejects a message from another conversation', async () => {
      const { a, dm, aSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        content: 'here',
      });

      const error = waitForException(aSocket, 'edit.message');
      aSocket.emit('edit.message', {
        messageId: message.id,
        conversationId: randomUUID(),
        content: 'there',
      });

      await error;
      expect((await messageRow(t, message.id))?.content).toBe('here');
    });
  });

  describe('delete.message', () => {
    it('deletes the sender’s own message, purges its media and tells everyone', async () => {
      const fetchSpy = stubBucket();
      const { a, dm, aSocket, bSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        media: [
          {
            name: 'a.png',
            url: `${BUCKET}/storage/chat/2024/a.png`,
            thumbnailUrl: `${BUCKET}/storage/chat/2024/a_thumb.png`,
            type: 'image/png',
            size: 1,
          },
          {
            name: 'b.png',
            url: 'https://elsewhere.test/storage/chat/b.png',
            type: 'image/png',
            size: 1,
          },
          { name: 'c.png', url: `${BUCKET}/storage/flat`, type: 'x', size: 1 },
          { name: 'd.png', url: '', type: 'x', size: 1 },
        ] as never,
      });

      const deleted = waitForEvent(bSocket, 'message.deleted');
      aSocket.emit('delete.message', {
        messageId: message.id,
        conversationId: dm.id,
      });

      expect(await deleted).toEqual({
        messageId: message.id,
        conversationId: dm.id,
      });
      expect(await messageRow(t, message.id)).toBeNull();
      const bodies = fetchSpy.mock.calls.map(([url, init]) => ({
        url,
        method: init?.method,
        body: JSON.parse(String(init?.body)),
      }));
      expect(bodies).toEqual([
        {
          url: `${BUCKET}/files`,
          method: 'DELETE',
          body: { bucket: 'chat', names: ['2024/a.png'] },
        },
        {
          url: `${BUCKET}/files`,
          method: 'DELETE',
          body: { bucket: 'chat', names: ['2024/a_thumb.png'] },
        },
      ]);
    });

    it('still deletes the message when the bucket is unreachable', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const { a, dm, aSocket, bSocket } = await dmPair();
      const message = await insertMessage(t, {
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

      const deleted = waitForEvent(bSocket, 'message.deleted');
      aSocket.emit('delete.message', {
        messageId: message.id,
        conversationId: dm.id,
      });

      await deleted;
      expect(await messageRow(t, message.id)).toBeNull();
    });

    it('still deletes the message when its media cannot be inspected', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const { a, dm, aSocket, bSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });
      const repo = t.dataSource.getRepository(Message);
      const realFindOne = repo.findOne.bind(repo);
      const chat = t.app.get(ChatService) as any;
      let failed = false;
      jest
        .spyOn(chat.messageRepository, 'findOne')
        .mockImplementation(async (options: any) => {
          if (
            !failed &&
            options?.where?.id === message.id &&
            !options.relations
          ) {
            failed = true;
            throw new Error('db hiccup');
          }
          return realFindOne(options);
        });

      const deleted = waitForEvent(bSocket, 'message.deleted');
      aSocket.emit('delete.message', {
        messageId: message.id,
        conversationId: dm.id,
      });

      await deleted;
      expect(failed).toBe(true);
      expect(await messageRow(t, message.id)).toBeNull();
    });

    it("refuses to delete someone else's DM message", async () => {
      const { a, dm, bSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      const error = waitForException(bSocket, 'delete.message');
      bSocket.emit('delete.message', {
        messageId: message.id,
        conversationId: dm.id,
      });

      await error;
      expect(await messageRow(t, message.id)).not.toBeNull();
    });

    it('lets moderators delete other members’ channel messages', async () => {
      const owner = await createUser(t);
      const member = await createUser(t);
      const moderator = await createUser(t);
      const { group, channel } = await createGroupWithChannel(t, owner, [
        member,
        moderator,
      ]);
      const message = await insertMessage(t, {
        conversationId: channel.id,
        senderId: member.id,
      });
      const memberSocket = await connectReady(t, member);
      const modSocket = await connectReady(t, moderator);

      const denied = waitForException(modSocket, 'delete.message');
      modSocket.emit('delete.message', {
        messageId: message.id,
        conversationId: channel.id,
      });
      await denied;
      expect(await messageRow(t, message.id)).not.toBeNull();

      await grant(t, group.id, moderator.id, ['delete_other_messages']);
      const deleted = waitForEvent(memberSocket, 'message.deleted');
      modSocket.emit('delete.message', {
        messageId: message.id,
        conversationId: channel.id,
      });

      expect((await deleted).messageId).toBe(message.id);
      expect(await messageRow(t, message.id)).toBeNull();
    });

    it('rejects an unknown message', async () => {
      const { dm, aSocket } = await dmPair();

      const error = waitForException(aSocket, 'delete.message');
      aSocket.emit('delete.message', {
        messageId: randomUUID(),
        conversationId: dm.id,
      });

      await error;
    });

    it('rejects a message from another conversation', async () => {
      const { a, dm, aSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      const error = waitForException(aSocket, 'delete.message');
      aSocket.emit('delete.message', {
        messageId: message.id,
        conversationId: randomUUID(),
      });

      await error;
      expect(await messageRow(t, message.id)).not.toBeNull();
    });
  });

  describe('toggle.reaction', () => {
    it('adds, extends and removes reactions and broadcasts each change', async () => {
      const { a, b, dm, aSocket, bSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });
      const toggle = async (socket: typeof aSocket, emoji: string) => {
        const update = waitForEvent<Message>(
          bSocket,
          'message.updated',
          (m) => m.id === message.id,
        );
        socket.emit('toggle.reaction', {
          messageId: message.id,
          conversationId: dm.id,
          emoji,
        });
        return (await update).reactions;
      };

      expect(await toggle(aSocket, '👍')).toEqual([
        { emoji: '👍', userIds: [a.id] },
      ]);
      expect(await toggle(bSocket, '👍')).toEqual([
        { emoji: '👍', userIds: [a.id, b.id] },
      ]);
      expect(await toggle(bSocket, '🎉')).toEqual([
        { emoji: '👍', userIds: [a.id, b.id] },
        { emoji: '🎉', userIds: [b.id] },
      ]);
      expect(await toggle(aSocket, '👍')).toEqual([
        { emoji: '👍', userIds: [b.id] },
        { emoji: '🎉', userIds: [b.id] },
      ]);
      expect(await toggle(bSocket, '🎉')).toEqual([
        { emoji: '👍', userIds: [b.id] },
      ]);
      expect((await messageRow(t, message.id))?.reactions).toEqual([
        { emoji: '👍', userIds: [b.id] },
      ]);
    });

    it('recovers from a malformed reactions column', async () => {
      const { a, dm, aSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
        reactions: { broken: true } as never,
      });

      const update = waitForEvent<Message>(
        aSocket,
        'message.updated',
        (m) => m.id === message.id,
      );
      aSocket.emit('toggle.reaction', {
        messageId: message.id,
        conversationId: dm.id,
        emoji: '🔥',
      });

      expect((await update).reactions).toEqual([
        { emoji: '🔥', userIds: [a.id] },
      ]);
    });

    it('rejects a reaction without an emoji', async () => {
      const { a, dm, aSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      const error = waitForException(aSocket, 'toggle.reaction');
      aSocket.emit('toggle.reaction', {
        messageId: message.id,
        conversationId: dm.id,
        emoji: '',
      });

      await error;
    });

    it('rejects an unknown message and a mismatched conversation', async () => {
      const { a, dm, aSocket } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      const unknown = waitForException(aSocket, 'toggle.reaction');
      aSocket.emit('toggle.reaction', {
        messageId: randomUUID(),
        conversationId: dm.id,
        emoji: '👍',
      });
      await unknown;

      const mismatched = waitForException(aSocket, 'toggle.reaction');
      aSocket.emit('toggle.reaction', {
        messageId: message.id,
        conversationId: randomUUID(),
        emoji: '👍',
      });
      await mismatched;
      expect((await messageRow(t, message.id))?.reactions ?? null).toBeNull();
    });

    // KNOWN BUG: handleToggleReaction (realtime.gateway.ts:1280) never checks
    // that the caller belongs to the conversation, so anyone who learns a
    // message id can react to (and broadcast updates of) a private DM.
    it.failing(
      'refuses reactions from users outside the conversation',
      async () => {
        const { a, dm, bSocket } = await dmPair();
        const outsider = await createUser(t);
        const outsiderSocket = await connectReady(t, outsider);
        const message = await insertMessage(t, {
          conversationId: dm.id,
          senderId: a.id,
        });

        const noBroadcast = expectNoEvent(bSocket, 'message.updated');
        outsiderSocket.emit('toggle.reaction', {
          messageId: message.id,
          conversationId: dm.id,
          emoji: '👀',
        });

        await noBroadcast;
        expect((await messageRow(t, message.id))?.reactions ?? null).toBeNull();
      },
    );
  });

  describe('ChatService guards', () => {
    it('refuses to update a missing message or one sent by someone else', async () => {
      const chat = t.app.get(ChatService);
      const { a, b, dm } = await dmPair();
      const message = await insertMessage(t, {
        conversationId: dm.id,
        senderId: a.id,
      });

      await expect(
        chat.updateMessage(randomUUID(), a.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
      await expect(
        chat.updateMessage(message.id, b.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_EDIT_FORBIDDEN });
    });

    it('refuses to react to a missing message', async () => {
      await expect(
        t.app
          .get(ChatService)
          .toggleMessageReaction(randomUUID(), randomUUID(), '👍'),
      ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
    });

    it('reports no ghost admins for an unknown conversation', async () => {
      expect(
        await t.app.get(ChatService).getGhostAdminUserIds(randomUUID()),
      ).toEqual(new Set());
    });
  });
});
