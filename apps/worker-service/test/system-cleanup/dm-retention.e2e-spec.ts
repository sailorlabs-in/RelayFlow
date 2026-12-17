import {
  createWorkerApp,
  QueueNames,
  resetTables,
  type WorkerApp,
} from '../utils/worker-app';
import type { Conversation, User } from '@chat-app/database';
import { ConversationType } from '@chat-app/database';
import type { Repository } from 'typeorm';

import { SystemCleanupProcessor } from '../../src/app/system-cleanup/processors/system-cleanup.processor';
import { deleteBucketMedia } from '../../src/app/system-cleanup/utils/bucket-storage.util';
import {
  bucketMedia,
  createConversation,
  createMessage,
  createUser,
  findMessage,
} from '../utils/seed';

const BUCKET_URL = process.env.BUCKET_URL as string;

interface BucketDelete {
  url: string;
  method: string;
  bucket: string;
  names: string[];
}

describe('DM retention cleanup (e2e)', () => {
  let w: WorkerApp;
  let processor: SystemCleanupProcessor;
  let fetchMock: jest.SpyInstance;

  beforeAll(async () => {
    w = await createWorkerApp();
    processor = w.get(SystemCleanupProcessor);
  });

  afterAll(async () => {
    await w.close();
  });

  beforeEach(async () => {
    await resetTables(w.dataSource);
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response('{}', { status: 200 }));
  });

  afterEach(() => jest.restoreAllMocks());

  /** Every DELETE the worker sent to the bucket, decoded. */
  const bucketDeletes = (): BucketDelete[] =>
    fetchMock.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: init.method,
      ...JSON.parse(init.body),
    }));

  const repositories = () =>
    processor as unknown as {
      userRepository: Repository<User>;
      conversationRepository: Repository<Conversation>;
    };

  const runRetention = () =>
    w.run(QueueNames.SYSTEM_CLEANUP, 'dm-retention-cleanup');

  describe('dm-retention-cleanup job', () => {
    it('applies the longer retention of the two participants', async () => {
      const ada = await createUser(w.dataSource, {
        retentionMediaDays: 10,
        retentionMessageDays: 100,
      });
      const bob = await createUser(w.dataSource, {
        retentionMediaDays: 5,
        retentionMessageDays: 50,
      });
      const dm = await createConversation(w.dataSource, [ada, bob]);

      const ancient = await createMessage(w.dataSource, dm, ada, 200, [
        bucketMedia('chat', 'a.png'),
        bucketMedia('chat', 'b.pdf', false),
      ]);
      const twoMonths = await createMessage(w.dataSource, dm, bob, 60, [
        bucketMedia('chat', 'c.png'),
      ]);
      const twoWeeks = await createMessage(w.dataSource, dm, ada, 14, [
        { ...bucketMedia('chat', 'old.png'), isExpired: true },
        bucketMedia('chat', 'd.png'),
      ]);
      const textOnly = await createMessage(w.dataSource, dm, bob, 30);
      const recent = await createMessage(w.dataSource, dm, ada, 2, [
        bucketMedia('chat', 'e.png'),
      ]);

      const outcome = await runRetention();

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { conversationsScanned: 1, messagesPurged: 1, mediaPurged: 2 },
      });

      // Older than 100 days: the message and all its files are gone.
      expect(await findMessage(w.dataSource, ancient.id)).toBeNull();
      // Older than 10 days: main files are purged and flagged, thumbnails kept.
      const keptTwoMonths = await findMessage(w.dataSource, twoMonths.id);
      expect(keptTwoMonths?.media).toEqual([
        { ...bucketMedia('chat', 'c.png'), isExpired: true },
      ]);
      const keptTwoWeeks = await findMessage(w.dataSource, twoWeeks.id);
      expect(keptTwoWeeks?.media?.map((item) => item.isExpired)).toEqual([
        true,
        true,
      ]);
      expect(await findMessage(w.dataSource, textOnly.id)).not.toBeNull();
      expect((await findMessage(w.dataSource, recent.id))?.media).toEqual([
        bucketMedia('chat', 'e.png'),
      ]);

      const deletes = bucketDeletes();
      expect(deletes.every((d) => d.url === `${BUCKET_URL}/files`)).toBe(true);
      expect(deletes.every((d) => d.method === 'DELETE')).toBe(true);
      expect(deletes[0]).toMatchObject({
        bucket: 'chat',
        names: ['a.png', 'thumb-a.png', 'b.pdf'],
      });
      expect(
        deletes
          .slice(1)
          .map((d) => d.names[0])
          .sort(),
      ).toEqual(['c.png', 'd.png']);
      expect(deletes).toHaveLength(3);
    });

    it('never deletes anything when a participant keeps history forever', async () => {
      const keeper = await createUser(w.dataSource, {
        retentionMediaDays: 0,
        retentionMessageDays: 0,
      });
      const other = await createUser(w.dataSource);
      const dm = await createConversation(w.dataSource, [keeper, other]);
      const old = await createMessage(w.dataSource, dm, other, 400, [
        bucketMedia('chat', 'forever.png'),
      ]);

      const outcome = await runRetention();

      expect(outcome.result).toEqual({
        conversationsScanned: 1,
        messagesPurged: 0,
        mediaPurged: 0,
      });
      expect((await findMessage(w.dataSource, old.id))?.media).toEqual([
        bucketMedia('chat', 'forever.png'),
      ]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('uses the sole member for self-chats and skips DMs without members', async () => {
      const solo = await createUser(w.dataSource, {
        retentionMediaDays: 3,
        retentionMessageDays: 7,
      });
      const selfChat = await createConversation(w.dataSource, [solo]);
      await createConversation(w.dataSource, []);
      const group = await createConversation(
        w.dataSource,
        [solo],
        ConversationType.GROUP,
      );

      const expired = await createMessage(w.dataSource, selfChat, solo, 8, [
        { name: 'no-urls', type: 'text/plain', size: 1 },
      ]);
      const expiredWeird = await createMessage(
        w.dataSource,
        selfChat,
        solo,
        9,
        { not: 'an array' },
      );
      const mediaDue = await createMessage(w.dataSource, selfChat, solo, 5, [
        bucketMedia('chat', 'self.png'),
      ]);
      const weirdMedia = await createMessage(w.dataSource, selfChat, solo, 5, {
        not: 'an array',
      });
      const linkless = await createMessage(w.dataSource, selfChat, solo, 5, [
        { name: 'pending-upload', type: 'image/png', size: 1 },
      ]);
      const alreadyPurged = await createMessage(
        w.dataSource,
        selfChat,
        solo,
        6,
        [{ ...bucketMedia('chat', 'done.png'), isExpired: true }],
      );
      const groupMessage = await createMessage(w.dataSource, group, solo, 500, [
        bucketMedia('chat', 'group.png'),
      ]);

      const outcome = await runRetention();

      expect(outcome.result).toEqual({
        conversationsScanned: 2,
        messagesPurged: 2,
        mediaPurged: 1,
      });
      expect(await findMessage(w.dataSource, expired.id)).toBeNull();
      expect(await findMessage(w.dataSource, expiredWeird.id)).toBeNull();
      expect(
        (await findMessage(w.dataSource, mediaDue.id))?.media?.[0].isExpired,
      ).toBe(true);
      expect((await findMessage(w.dataSource, weirdMedia.id))?.media).toEqual({
        not: 'an array',
      });
      expect((await findMessage(w.dataSource, linkless.id))?.media).toEqual([
        { name: 'pending-upload', type: 'image/png', size: 1 },
      ]);
      expect(
        (await findMessage(w.dataSource, alreadyPurged.id))?.updatedAt,
      ).toEqual(alreadyPurged.updatedAt);
      // Group conversations are out of scope for DM retention.
      expect(await findMessage(w.dataSource, groupMessage.id)).not.toBeNull();
      expect(bucketDeletes().map((d) => d.names)).toEqual([['self.png']]);
    });

    it('falls back to the default 30/90 days when the participants cannot be loaded', async () => {
      const ada = await createUser(w.dataSource, {
        retentionMediaDays: 1,
        retentionMessageDays: 1,
      });
      const dm = await createConversation(w.dataSource, [ada]);
      const hundredDays = await createMessage(w.dataSource, dm, ada, 100);
      const fortyDays = await createMessage(w.dataSource, dm, ada, 40, [
        bucketMedia('chat', 'forty.png'),
      ]);
      const twentyDays = await createMessage(w.dataSource, dm, ada, 20, [
        bucketMedia('chat', 'twenty.png'),
      ]);
      const repository = repositories().userRepository;
      jest.spyOn(repository, 'find').mockResolvedValueOnce([]);

      const outcome = await runRetention();

      expect(outcome.result).toEqual({
        conversationsScanned: 1,
        messagesPurged: 1,
        mediaPurged: 1,
      });
      expect(await findMessage(w.dataSource, hundredDays.id)).toBeNull();
      expect(
        (await findMessage(w.dataSource, fortyDays.id))?.media?.[0].isExpired,
      ).toBe(true);
      expect(
        (await findMessage(w.dataSource, twentyDays.id))?.media?.[0].isExpired,
      ).toBeUndefined();
    });

    it('keeps the database clean even when the bucket is unreachable', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      const ada = await createUser(w.dataSource);
      const dm = await createConversation(w.dataSource, [ada]);
      const old = await createMessage(w.dataSource, dm, ada, 120, [
        bucketMedia('chat', 'gone.png'),
      ]);

      const outcome = await runRetention();

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { messagesPurged: 1 },
      });
      expect(await findMessage(w.dataSource, old.id)).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('fails the job when the database is unavailable', async () => {
      const repository = repositories().conversationRepository;
      jest
        .spyOn(repository, 'find')
        .mockRejectedValue(new Error('database unavailable'));

      const outcome = await runRetention();

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'database unavailable',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('deleteBucketMedia', () => {
    const url = (bucket: string, name: string) =>
      `${BUCKET_URL}/storage/${bucket}/${name}`;

    it('does nothing for an empty or missing list', async () => {
      await expect(deleteBucketMedia([], BUCKET_URL)).resolves.toEqual({
        deletedCount: 0,
      });
      await expect(
        deleteBucketMedia(null as unknown as string[], BUCKET_URL),
      ).resolves.toEqual({ deletedCount: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('ignores URLs outside the bucket and URLs without an object name', async () => {
      const result = await deleteBucketMedia(
        [
          'https://elsewhere.test/storage/chat/a.png',
          `${BUCKET_URL}/storage/only-bucket`,
          '',
          42 as unknown as string,
        ],
        BUCKET_URL,
      );

      expect(result).toEqual({ deletedCount: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('groups by bucket, keeps nested paths and deletes in batches of 20', async () => {
      const chat = Array.from({ length: 25 }, (_, i) => `f${i}.png`);

      const result = await deleteBucketMedia(
        [
          ...chat.map((name) => url('chat', name)),
          url('avatars', 'user/1/face.png'),
        ],
        `${BUCKET_URL}///`,
      );

      expect(result).toEqual({ deletedCount: 26 });
      expect(bucketDeletes()).toEqual([
        {
          url: `${BUCKET_URL}/files`,
          method: 'DELETE',
          bucket: 'chat',
          names: chat.slice(0, 20),
        },
        {
          url: `${BUCKET_URL}/files`,
          method: 'DELETE',
          bucket: 'chat',
          names: chat.slice(20),
        },
        {
          url: `${BUCKET_URL}/files`,
          method: 'DELETE',
          bucket: 'avatars',
          names: ['user/1/face.png'],
        },
      ]);
      expect(fetchMock.mock.calls[0][1].headers).toEqual({
        'Content-Type': 'application/json',
      });
    });

    it('falls back to the default bucket host when none is configured', async () => {
      const result = await deleteBucketMedia(
        ['https://bucket.umangsailor.com/storage/chat/x.png'],
        '',
      );

      expect(result).toEqual({ deletedCount: 1 });
      expect(bucketDeletes()).toEqual([
        {
          url: 'https://bucket.umangsailor.com/files',
          method: 'DELETE',
          bucket: 'chat',
          names: ['x.png'],
        },
      ]);
    });

    it('logs and swallows bucket errors', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      await expect(
        deleteBucketMedia([url('chat', 'a.png')], BUCKET_URL),
      ).resolves.toEqual({ deletedCount: 1 });
    });
  });
});
