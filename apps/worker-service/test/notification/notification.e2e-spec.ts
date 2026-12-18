import {
  createWorkerApp,
  QueueNames,
  vibeMock,
  type WorkerApp,
} from '../utils/worker-app';
import { ConfigService } from '@nestjs/config';

import { NotificationProcessor } from '../../src/app/notification/processors/notification.processor';

describe('Notification processor (e2e)', () => {
  let w: WorkerApp;
  let processor: NotificationProcessor;

  beforeAll(async () => {
    w = await createWorkerApp();
    processor = w.get(NotificationProcessor);
  });

  afterAll(async () => {
    await w.close();
  });

  beforeEach(() => vibeMock.reset());

  afterEach(() => jest.restoreAllMocks());

  /** Forgets the cached vibe-message client so the next job builds a new one. */
  const dropClient = () => {
    (processor as unknown as { serverClient?: unknown }).serverClient =
      undefined;
  };

  it('pushes a visible notification to every recipient', async () => {
    const outcome = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
      title: 'Ada',
      body: 'Hello there',
      recipients: ['user-1', 'user-2'],
      metadata: { conversationId: 'c-1', type: 'dm' },
    });

    expect(outcome).toMatchObject({
      state: 'completed',
      result: {
        success: true,
        processedAt: expect.any(String),
        response: { success: true, delivered: 2 },
      },
    });
    expect(vibeMock.sent).toEqual([
      {
        notificationData: {
          title: 'Ada',
          body: 'Hello there',
          icon: '/logo.png',
          click_action: '/',
          data: { conversationId: 'c-1', type: 'dm' },
        },
        externalUsers: ['user-1', 'user-2'],
      },
    ]);
  });

  it('sends silent notifications as data only', async () => {
    const outcome = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
      title: 'ignored',
      body: 'ignored',
      recipients: ['user-3'],
      metadata: { type: 'badge-sync' },
      silent: true,
    });

    expect(outcome.state).toBe('completed');
    expect(vibeMock.sent).toEqual([
      {
        notificationData: { silent: true, data: { type: 'badge-sync' } },
        externalUsers: ['user-3'],
      },
    ]);
  });

  it('fails the job when vibe-message rejects the push', async () => {
    vibeMock.failNext = true;

    const outcome = await w.run(
      QueueNames.NOTIFICATIONS,
      'send-push',
      { title: 't', body: 'b', recipients: ['user-4'], metadata: {} },
      { attempts: 1 },
    );

    expect(outcome).toMatchObject({
      state: 'failed',
      failedReason: 'vibe-message send failed (e2e stub)',
    });
    expect(vibeMock.sent).toHaveLength(0);
  });

  it('rethrows non-Error rejections from the SDK as they are', async () => {
    const client = (
      processor as unknown as {
        serverClient: { notification: (payload: unknown) => Promise<unknown> };
      }
    ).serverClient;
    jest.spyOn(client, 'notification').mockRejectedValueOnce('quota exceeded');

    await expect(
      processor.process({
        id: 'manual-1',
        name: 'send-push',
        data: { title: 't', body: 'b', recipients: ['user-5'], metadata: {} },
      } as never),
    ).rejects.toBe('quota exceeded');
  });

  it('skips the push when the vibe-message credentials are missing', async () => {
    dropClient();
    const config = w.get(ConfigService);
    const realGet = config.get.bind(config);
    jest
      .spyOn(config, 'get')
      .mockImplementation((key: string, ...rest: unknown[]) =>
        key.startsWith('VIBE_') ? undefined : realGet(key, ...(rest as [])),
      );
    const { VIBE_APP_ID, VIBE_SECRET_KEY } = process.env;
    delete process.env.VIBE_APP_ID;
    delete process.env.VIBE_SECRET_KEY;

    try {
      const outcome = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
        title: 't',
        body: 'b',
        recipients: ['user-6'],
        metadata: {},
      });

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { success: false, reason: 'vibe-message not initialized' },
      });
      expect(vibeMock.sent).toHaveLength(0);
    } finally {
      process.env.VIBE_APP_ID = VIBE_APP_ID;
      process.env.VIBE_SECRET_KEY = VIBE_SECRET_KEY;
    }
  });

  it('skips the push when the vibe-message client cannot be created', async () => {
    dropClient();
    vibeMock.failInit = true;

    const outcome = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
      title: 't',
      body: 'b',
      recipients: ['user-7'],
      metadata: {},
    });

    expect(outcome).toMatchObject({
      state: 'completed',
      result: { success: false, reason: 'vibe-message not initialized' },
    });
    expect(vibeMock.sent).toHaveLength(0);
  });

  it('falls back to process.env credentials and recovers on the next job', async () => {
    dropClient();
    const config = w.get(ConfigService);
    const realGet = config.get.bind(config);
    jest
      .spyOn(config, 'get')
      .mockImplementation((key: string, ...rest: unknown[]) =>
        key.startsWith('VIBE_') ? undefined : realGet(key, ...(rest as [])),
      );

    const outcome = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
      title: 'Back',
      body: 'online',
      recipients: ['user-8'],
      metadata: null,
    });

    expect(outcome).toMatchObject({
      state: 'completed',
      result: { success: true },
    });
    expect(vibeMock.sent).toEqual([
      expect.objectContaining({ externalUsers: ['user-8'] }),
    ]);
  });
});
