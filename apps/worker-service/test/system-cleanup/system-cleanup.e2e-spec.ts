import {
  createWorkerApp,
  mailMock,
  QueueNames,
  resetTables,
  type WorkerApp,
} from '../utils/worker-app';
import type { User } from '@chat-app/database';
import type { Queue } from 'bullmq';
import type { Repository } from 'typeorm';

import { SystemCleanupProcessor } from '../../src/app/system-cleanup/processors/system-cleanup.processor';
import { SystemCleanupService } from '../../src/app/system-cleanup/services/system-cleanup.service';
import { backdate, createUser, findUser } from '../utils/seed';

const SCHEDULES = [
  { name: 'midnight-queue-cleanup', pattern: '0 0 * * *' },
  { name: 'unverified-users-cleanup', pattern: '0 * * * *' },
  { name: 'dm-retention-cleanup', pattern: '0 4 * * *' },
];

type QueueOwner = {
  notificationsQueue: Queue;
  emailsQueue: Queue;
  systemCleanupQueue: Queue;
};

describe('System cleanup (e2e)', () => {
  let w: WorkerApp;
  let service: SystemCleanupService;
  let processor: SystemCleanupProcessor;
  let cleanupQueue: Queue;

  beforeAll(async () => {
    w = await createWorkerApp();
    service = w.get(SystemCleanupService);
    processor = w.get(SystemCleanupProcessor);
    cleanupQueue = (service as unknown as QueueOwner).systemCleanupQueue;
  });

  afterAll(async () => {
    await w.close();
  });

  afterEach(() => jest.restoreAllMocks());

  const repeatableNames = async () =>
    (await cleanupQueue.getRepeatableJobs()).map((job) => job.name).sort();

  describe('scheduling on startup', () => {
    it('registers the three repeatable cleanup jobs with their default cron patterns', async () => {
      const jobs = await cleanupQueue.getRepeatableJobs();

      expect(jobs).toHaveLength(3);
      expect(jobs.map(({ name, pattern }) => ({ name, pattern }))).toEqual(
        expect.arrayContaining(SCHEDULES),
      );
    });

    it('does not register duplicates when the worker boots again', async () => {
      await service.onApplicationBootstrap();

      expect(await repeatableNames()).toEqual(
        SCHEDULES.map(({ name }) => name).sort(),
      );
    });

    it('registers a schedule again after it was removed', async () => {
      for (const job of await cleanupQueue.getRepeatableJobs()) {
        await cleanupQueue.removeRepeatableByKey(job.key);
      }
      expect(await repeatableNames()).toEqual([]);

      await service.registerMidnightCleanupSchedule();
      await service.registerUnverifiedUsersCleanupSchedule();
      await service.registerDmRetentionCleanupSchedule();

      expect(await repeatableNames()).toEqual(
        SCHEDULES.map(({ name }) => name).sort(),
      );
    });

    it('treats a job whose key mentions the schedule as already registered', async () => {
      jest.spyOn(cleanupQueue, 'getRepeatableJobs').mockResolvedValue(
        SCHEDULES.map(({ name }) => ({
          key: `legacy:${name}:::0 0 * * *`,
          name: 'renamed',
          id: null,
          endDate: null,
          tz: null,
          pattern: null,
          every: null,
          next: 0,
        })) as never,
      );
      const add = jest.spyOn(cleanupQueue, 'add');

      await service.registerMidnightCleanupSchedule();
      await service.registerUnverifiedUsersCleanupSchedule();
      await service.registerDmRetentionCleanupSchedule();

      expect(add).not.toHaveBeenCalled();
    });

    it('adds the schedule when no existing job matches by name or key', async () => {
      jest
        .spyOn(cleanupQueue, 'getRepeatableJobs')
        .mockResolvedValue([{ name: 'something-else' }] as never);
      const add = jest
        .spyOn(cleanupQueue, 'add')
        .mockResolvedValue(undefined as never);

      await service.registerMidnightCleanupSchedule();
      await service.registerUnverifiedUsersCleanupSchedule();
      await service.registerDmRetentionCleanupSchedule();

      expect(add.mock.calls.map(([name, , opts]) => [name, opts])).toEqual(
        SCHEDULES.map(({ name, pattern }) => [
          name,
          {
            repeat: { pattern },
            jobId: name,
            removeOnComplete: true,
            removeOnFail: true,
          },
        ]),
      );
    });

    it('logs and swallows Redis errors while registering schedules', async () => {
      jest
        .spyOn(cleanupQueue, 'getRepeatableJobs')
        .mockRejectedValue(new Error('redis down'));

      await expect(
        service.registerMidnightCleanupSchedule(),
      ).resolves.toBeUndefined();
      await expect(
        service.registerUnverifiedUsersCleanupSchedule(),
      ).resolves.toBeUndefined();
      await expect(
        service.registerDmRetentionCleanupSchedule(),
      ).resolves.toBeUndefined();
    });
  });

  describe('startup purge', () => {
    it('removes completed notification and email jobs from Redis', async () => {
      const push = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
        title: 't',
        body: 'b',
        recipients: ['u'],
        metadata: {},
      });
      const mail = await w.run(QueueNames.EMAILS, 'unknown-email');
      expect([push.state, mail.state]).toEqual(['completed', 'completed']);

      await service.runStartupPurge();

      expect(
        await w.queue(QueueNames.NOTIFICATIONS).getJob(push.job.id as string),
      ).toBeUndefined();
      expect(
        await w.queue(QueueNames.EMAILS).getJob(mail.job.id as string),
      ).toBeUndefined();
    });

    it('keeps the worker booting when the purge fails', async () => {
      jest
        .spyOn((service as unknown as QueueOwner).notificationsQueue, 'clean')
        .mockRejectedValue(new Error('redis down'));

      await expect(service.runStartupPurge()).resolves.toBeUndefined();
    });
  });

  describe('midnight-queue-cleanup', () => {
    it('purges completed notification and email jobs and reports the counts', async () => {
      const push = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
        title: 't',
        body: 'b',
        recipients: ['u'],
        metadata: {},
      });
      const mail = await w.run(QueueNames.EMAILS, 'unknown-email');

      const outcome = await w.run(
        QueueNames.SYSTEM_CLEANUP,
        'midnight-queue-cleanup',
      );

      expect(outcome).toMatchObject({
        state: 'completed',
        result: {
          timestamp: expect.any(String),
          notifications: { completedPurged: 1, failedPurged: 0 },
          emails: { completedPurged: 1, failedPurged: 0 },
        },
      });
      expect(
        await w.queue(QueueNames.NOTIFICATIONS).getJob(push.job.id as string),
      ).toBeUndefined();
      expect(
        await w.queue(QueueNames.EMAILS).getJob(mail.job.id as string),
      ).toBeUndefined();
    });

    it('keeps recently failed jobs (they are only purged after 7 days)', async () => {
      mailMock.failNext = true;
      const failed = await w.run(
        QueueNames.EMAILS,
        'send-2fa-email',
        { email: 'x@relayflow.test', displayName: 'X', otp: '1' },
        { attempts: 1 },
      );
      expect(failed.state).toBe('failed');

      const outcome = await w.run(
        QueueNames.SYSTEM_CLEANUP,
        'midnight-queue-cleanup',
      );

      expect(outcome.result.emails.failedPurged).toBe(0);
      expect(
        await w.queue(QueueNames.EMAILS).getJob(failed.job.id as string),
      ).toBeDefined();
    });

    it('runs the queue cleanup for unknown job names too', async () => {
      const outcome = await w.run(QueueNames.SYSTEM_CLEANUP, 'mystery-job');

      expect(outcome).toMatchObject({
        state: 'completed',
        result: {
          notifications: expect.any(Object),
          emails: expect.any(Object),
        },
      });
    });

    it('fails the job when Redis rejects the cleanup', async () => {
      jest
        .spyOn((processor as unknown as QueueOwner).notificationsQueue, 'clean')
        .mockRejectedValue(new Error('redis down'));

      const outcome = await w.run(
        QueueNames.SYSTEM_CLEANUP,
        'midnight-queue-cleanup',
      );

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'redis down',
      });
    });
  });

  describe('unverified-users-cleanup', () => {
    beforeEach(() => resetTables(w.dataSource));

    it('deletes unverified accounts older than 24 hours only', async () => {
      const expired = await createUser(w.dataSource, { isVerified: false });
      await backdate(w.dataSource, 'user', expired.id, 2);
      const fresh = await createUser(w.dataSource, { isVerified: false });
      await backdate(w.dataSource, 'user', fresh.id, 0.5);
      const verified = await createUser(w.dataSource, { isVerified: true });
      await backdate(w.dataSource, 'user', verified.id, 30);

      const outcome = await w.run(
        QueueNames.SYSTEM_CLEANUP,
        'unverified-users-cleanup',
      );

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { affected: 1 },
      });
      expect(await findUser(w.dataSource, expired.id)).toBeNull();
      expect(await findUser(w.dataSource, fresh.id)).not.toBeNull();
      expect(await findUser(w.dataSource, verified.id)).not.toBeNull();
    });

    it('reports zero when nothing is due', async () => {
      await createUser(w.dataSource, { isVerified: false });

      const outcome = await w.run(
        QueueNames.SYSTEM_CLEANUP,
        'unverified-users-cleanup',
      );

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { affected: 0 },
      });
    });

    it('treats a delete result without a count as zero', async () => {
      const repository = (
        processor as unknown as { userRepository: Repository<User> }
      ).userRepository;
      jest
        .spyOn(repository, 'delete')
        .mockResolvedValue({ raw: [], affected: undefined });

      const outcome = await w.run(
        QueueNames.SYSTEM_CLEANUP,
        'unverified-users-cleanup',
      );

      expect(outcome.result).toEqual({ affected: 0 });
    });

    it('fails the job when the database rejects the delete', async () => {
      const repository = (
        processor as unknown as { userRepository: Repository<User> }
      ).userRepository;
      jest
        .spyOn(repository, 'delete')
        .mockRejectedValue(new Error('database unavailable'));

      const outcome = await w.run(
        QueueNames.SYSTEM_CLEANUP,
        'unverified-users-cleanup',
      );

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'database unavailable',
      });
    });
  });
});
