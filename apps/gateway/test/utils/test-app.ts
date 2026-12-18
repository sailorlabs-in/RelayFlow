import { RedisService } from '@chat-app/redis';
import { QueueNames, type QueueName } from '@chat-app/queues';
import { getQueueToken } from '@nestjs/bullmq';
import type { DynamicModule, INestApplication, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { Job, Queue } from 'bullmq';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { DataSource } from 'typeorm';

import { AppModule } from '../../src/app/app.module';
import { CryptoService } from '../../src/app/crypto/services/crypto.service';
import { configureApp } from '../../src/setup-app';
// Shared e2e stub (jest maps 'vibe-message' to it); tools/ is not an Nx project.
// eslint-disable-next-line @nx/enforce-module-boundaries
import { vibeMock } from '../../../../tools/e2e/mocks/vibe-message';

export interface TestAppOptions {
  /** Keep the real in-memory throttler (default: every request is allowed). */
  realThrottler?: boolean;
  /** Extra modules mounted next to AppModule (test-only fixtures). */
  imports?: Array<Type<unknown> | DynamicModule>;
  /** Extra provider overrides. */
  configure?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
}

export interface TestApp {
  app: NestExpressApplication;
  server: Server;
  /** http://127.0.0.1:<port>, for Socket.IO clients. */
  baseUrl: string;
  dataSource: DataSource;
  redis: RedisService;
  publicKey: string;
  queue(name: QueueName): Queue;
  /** Jobs of a queue, newest first, optionally filtered by job name. */
  jobs(name: QueueName, jobName?: string): Promise<Job[]>;
  close(): Promise<void>;
}

/** Throttler storage that never blocks, so suites can call rate-limited routes freely. */
const unlimitedThrottlerStorage = {
  increment: async () => ({
    totalHits: 1,
    timeToExpire: 60,
    isBlocked: false,
    timeToBlockExpire: 0,
  }),
};

/**
 * Boots the whole gateway (AppModule plus the same HTTP pipeline as main.ts)
 * on a random port, against the e2e database and Redis DB.
 */
export async function createTestApp(
  options: TestAppOptions = {},
): Promise<TestApp> {
  let builder = Test.createTestingModule({
    imports: [AppModule, ...(options.imports ?? [])],
  });
  if (!options.realThrottler) {
    builder = builder
      .overrideProvider(ThrottlerStorage)
      .useValue(unlimitedThrottlerStorage);
  }
  if (options.configure) {
    builder = options.configure(builder);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: process.env.E2E_APP_LOGS === 'true' ? undefined : false,
  });
  configureApp(app);
  await app.listen(0, '127.0.0.1');

  const server = app.getHttpServer() as Server;
  const { port } = server.address() as AddressInfo;
  const queues = new Map<QueueName, Queue>();
  const queue = (name: QueueName): Queue => {
    if (!queues.has(name)) {
      queues.set(name, app.get<Queue>(getQueueToken(name), { strict: false }));
    }
    return queues.get(name) as Queue;
  };

  vibeMock.reset();

  return {
    app,
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    dataSource: app.get(DataSource),
    redis: app.get(RedisService),
    publicKey: app.get(CryptoService).publicKey,
    queue,
    async jobs(name, jobName) {
      const all = await queue(name).getJobs([
        'waiting',
        'delayed',
        'active',
        'completed',
        'failed',
        'prioritized',
      ]);
      return all
        .filter((job) => !jobName || job.name === jobName)
        .sort((a, b) => b.timestamp - a.timestamp);
    },
    close: () => closeApp(app),
  };
}

export async function closeApp(app?: INestApplication): Promise<void> {
  if (app) {
    await app.close();
  }
}

export { QueueNames, vibeMock };
