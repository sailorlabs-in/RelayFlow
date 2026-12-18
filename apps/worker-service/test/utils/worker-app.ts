import { QueueNames, type QueueName } from '@chat-app/queues';
import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication, Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { type Job, type JobsOptions, type Queue, QueueEvents } from 'bullmq';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';

import { AppModule } from '../../src/app/app.module';
// Shared e2e stub (jest maps 'vibe-message' to it); tools/ is not an Nx project.
// eslint-disable-next-line @nx/enforce-module-boundaries
import { vibeMock } from '../../../../tools/e2e/mocks/vibe-message';
import { mailMock, templateMock } from './external-mocks';

// Hoisted above the imports: the processors must load the stubs, never the
// real SMTP client. A spec must import this file before anything that loads
// the email processor, or the processor keeps the real modules.
jest.mock('nodemailer', () => {
  const actual = jest.requireActual('nodemailer');
  const { createTransportStub } = jest.requireActual('./external-mocks');
  return { ...actual, createTransport: createTransportStub };
});
jest.mock('ejs', () => {
  const actual = jest.requireActual('ejs');
  const { renderFileStub } = jest.requireActual('./external-mocks');
  return { ...actual, renderFile: renderFileStub(actual.renderFile) };
});

export interface JobOutcome<R = any> {
  job: Job;
  state: 'completed' | 'failed';
  result?: R;
  failedReason?: string;
}

export interface WorkerApp {
  app: INestApplication;
  dataSource: DataSource;
  queue(name: QueueName): Queue;
  /** Resolves a provider of the running app (processors, services). */
  get<T>(type: Type<T>): T;
  /**
   * Adds a job to a real queue and waits until the worker has finished it.
   * Failed jobs resolve with state "failed" instead of rejecting. Pass
   * `{ attempts: 1 }` to skip the queue's retry backoff on failures.
   */
  run<R = any>(
    name: QueueName,
    jobName: string,
    data?: unknown,
    opts?: JobsOptions,
  ): Promise<JobOutcome<R>>;
  close(): Promise<void>;
}

const JOB_TIMEOUT_MS = 15000;

/**
 * Boots the whole worker service (AppModule) against the e2e database and
 * Redis DB. `app.init()` starts the BullMQ workers, so jobs added to the
 * queues are processed in this process.
 */
async function flushQueues(config: ConfigService): Promise<void> {
  const db = config.get<number>('redis.db', 0);
  if (!db) {
    throw new Error('Refusing to flush Redis DB 0 from the e2e tests');
  }
  const redis = new Redis({
    host: config.get<string>('redis.host'),
    port: config.get<number>('redis.port'),
    password: config.get<string>('redis.password') || undefined,
    db,
    lazyConnect: true,
  });
  try {
    await redis.connect();
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

export async function createWorkerApp(): Promise<WorkerApp> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  // Gateway suites in the same run leave jobs in the shared queues. Drop
  // them before the workers start, or they pollute this suite's assertions.
  await flushQueues(moduleRef.get(ConfigService));
  const app = moduleRef.createNestApplication({
    logger: process.env.E2E_APP_LOGS === 'true' ? undefined : false,
  });
  await app.init();

  const config = app.get(ConfigService);
  const connection = {
    host: config.get<string>('redis.host'),
    port: config.get<number>('redis.port'),
    password: config.get<string>('redis.password') || undefined,
    db: config.get<number>('redis.db'),
  };

  const queues = new Map<QueueName, Queue>();
  const queue = (name: QueueName): Queue => {
    if (!queues.has(name)) {
      queues.set(name, app.get<Queue>(getQueueToken(name), { strict: false }));
    }
    return queues.get(name) as Queue;
  };

  const events = new Map<QueueName, QueueEvents>();
  const queueEvents = async (name: QueueName): Promise<QueueEvents> => {
    let queueEvent = events.get(name);
    if (!queueEvent) {
      queueEvent = new QueueEvents(name, { connection });
      events.set(name, queueEvent);
      await queueEvent.waitUntilReady();
    }
    return queueEvent;
  };

  mailMock.reset();
  templateMock.reset();
  vibeMock.reset();

  return {
    app,
    dataSource: app.get(DataSource),
    queue,
    get: <T>(type: Type<T>) => app.get(type, { strict: false }),
    async run(name, jobName, data = {}, opts) {
      const listener = await queueEvents(name);
      const job = await queue(name).add(jobName, data, opts);
      try {
        const result = await job.waitUntilFinished(listener, JOB_TIMEOUT_MS);
        return { job, state: 'completed', result };
      } catch (error) {
        const state = await job.getState();
        if (state !== 'failed') {
          throw error;
        }
        const failed = await queue(name).getJob(job.id as string);
        return {
          job,
          state: 'failed',
          failedReason: failed?.failedReason ?? (error as Error).message,
        };
      }
    },
    async close() {
      for (const queueEvent of events.values()) {
        await queueEvent.close();
      }
      await app.close();
    },
  };
}

/** Empties the tables the worker reads, so sweeps only see a test's rows. */
export async function resetTables(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'TRUNCATE TABLE "message", "conversation_member", "conversation", "user" CASCADE',
  );
}

export { mailMock, QueueNames, templateMock, vibeMock };
