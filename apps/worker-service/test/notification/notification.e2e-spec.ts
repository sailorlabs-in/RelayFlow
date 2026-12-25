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
        response: { notificationId: 1, sent: 2, failed: 0 },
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
          tag: 'dm',
          timestamp: expect.any(Number),
        },
        externalUsers: ['user-1', 'user-2'],
        idempotencyKey: expect.stringMatching(/^send-push-.+-\d+$/),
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
        data: { type: 'badge-sync' },
        externalUsers: ['user-3'],
        idempotencyKey: expect.any(String),
      },
    ]);
  });

  it.each([
    [
      'a message',
      {
        conversationId: '11111111-2222-3333-4444-555555555555',
        messageId: 'm-1',
        isMention: false,
      },
      {
        tag: 'conversation-11111111-2222-3333-4444-555555555555',
        renotify: true,
        actions: [{ action: 'reply', title: 'Reply' }],
      },
      { collapseKey: '11111111222233334444555555555555' },
    ],
    [
      'a mention',
      { conversationId: 'c-1', messageId: 'm-2', isMention: true },
      { tag: 'mention-m-2', actions: [{ action: 'reply', title: 'Reply' }] },
      {},
    ],
    [
      'a call',
      { type: 'dm_call', conversationId: 'c-1' },
      { tag: 'call-c-1', renotify: true, vibrate: expect.any(Array) },
      { ttl: 45, urgency: 'high' },
    ],
    [
      'a voice ping',
      { type: 'voice_ping', conversationId: 'c-1' },
      { tag: 'voice-c-1', renotify: true },
      { ttl: 600 },
    ],
    [
      'an active voice channel',
      { type: 'voice_active', conversationId: 'c-1' },
      { tag: 'voice-c-1' },
      { ttl: 600, urgency: 'low' },
    ],
    [
      'a friend request',
      { type: 'friend_request', requestId: 'r-1' },
      { tag: 'friend-r-1' },
      {},
    ],
    [
      'a test push',
      { type: 'test_notification' },
      { tag: 'test', renotify: true },
      { ttl: 60, urgency: 'high' },
    ],
  ])(
    'picks the content and delivery options for %s',
    async (_kind, metadata, content, delivery) => {
      await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
        title: 't',
        body: 'b',
        recipients: ['user-1'],
        metadata,
      });

      expect(vibeMock.sent).toEqual([
        {
          notificationData: {
            title: 't',
            body: 'b',
            icon: '/logo.png',
            click_action: '/',
            data: metadata,
            timestamp: expect.any(Number),
            ...content,
          },
          externalUsers: ['user-1'],
          idempotencyKey: expect.any(String),
          ...delivery,
        },
      ]);
    },
  );

  it('never sends a push without recipients, which would reach everyone', async () => {
    const outcome = await w.run(QueueNames.NOTIFICATIONS, 'send-push', {
      title: 't',
      body: 'b',
      recipients: [],
      metadata: {},
    });

    expect(outcome).toMatchObject({
      state: 'completed',
      result: { success: false, reason: 'no recipients' },
    });
    expect(vibeMock.sent).toHaveLength(0);
  });

  it('reuses the idempotency key when a failed job is retried', async () => {
    const client = (
      processor as unknown as {
        serverClient: { notification: (payload: unknown) => Promise<unknown> };
      }
    ).serverClient;
    const send = jest
      .spyOn(client, 'notification')
      .mockRejectedValueOnce(new Error('timeout'));

    const outcome = await w.run(
      QueueNames.NOTIFICATIONS,
      'send-push',
      { title: 't', body: 'b', recipients: ['user-1'], metadata: {} },
      { attempts: 2 },
    );

    expect(outcome.state).toBe('completed');
    const keys = send.mock.calls.map(
      ([payload]) => (payload as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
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
