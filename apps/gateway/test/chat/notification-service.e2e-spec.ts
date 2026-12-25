import type { ConfigService } from '@nestjs/config';

import { NotificationService } from '../../src/app/chat/services/notification.service';
import { createTestApp, vibeMock, type TestApp } from '../utils/test-app';

describe('NotificationService (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    vibeMock.reset();
    jest.restoreAllMocks();
  });

  afterAll(() => t.close());

  /** A fresh service, as Nest would build it, with a given config lookup. */
  const serviceWith = (get: (key: string) => string | undefined) =>
    new NotificationService({ get } as unknown as ConfigService);

  it('sends web pushes through vibe-message with the app defaults', async () => {
    const service = t.app.get(NotificationService);

    await service.sendPushNotification(
      'New message',
      'Hello there',
      ['user-1:device-1', 'user-2'],
      { conversationId: 'c-1' },
    );

    expect(vibeMock.sent).toEqual([
      {
        notificationData: {
          title: 'New message',
          body: 'Hello there',
          icon: '/logo.png',
          click_action: '/',
          data: { conversationId: 'c-1' },
        },
        externalUsers: ['user-1:device-1', 'user-2'],
      },
    ]);
  });

  it('never sends without recipients, which would reach everyone', async () => {
    await t.app.get(NotificationService).sendPushNotification('t', 'b', []);

    expect(vibeMock.sent).toEqual([]);
  });

  it('logs and swallows a failed send', async () => {
    const service = t.app.get(NotificationService);
    vibeMock.failNext = true;

    await expect(
      service.sendPushNotification('t', 'b', ['user-1']),
    ).resolves.toBeUndefined();
    expect(vibeMock.sent).toEqual([]);

    await service.sendPushNotification('again', 'b', ['user-1']);
    expect(vibeMock.sent).toHaveLength(1);
  });

  it('falls back to process.env when the config has no credentials', async () => {
    const service = serviceWith(() => undefined);
    service.onModuleInit();

    await service.sendPushNotification('env', 'body', ['user-9']);

    expect(vibeMock.sent.map((n) => n.externalUsers)).toEqual([['user-9']]);
  });

  it('skips notifications when vibe-message is not configured', async () => {
    const appId = process.env.VIBE_APP_ID;
    const secret = process.env.VIBE_SECRET_KEY;
    delete process.env.VIBE_APP_ID;
    delete process.env.VIBE_SECRET_KEY;
    try {
      const service = serviceWith(() => undefined);

      await expect(
        service.sendPushNotification('t', 'b', ['user-1']),
      ).resolves.toBeUndefined();
      expect(vibeMock.sent).toEqual([]);
    } finally {
      process.env.VIBE_APP_ID = appId;
      process.env.VIBE_SECRET_KEY = secret;
    }
  });

  it('skips notifications when the client cannot be created, and retries later', async () => {
    const service = serviceWith((key) =>
      key === 'VIBE_APP_ID'
        ? 'app'
        : key === 'VIBE_SECRET_KEY'
          ? 'secret'
          : undefined,
    );
    vibeMock.failInit = true;

    await service.sendPushNotification('t', 'b', ['user-1']);
    expect(vibeMock.sent).toEqual([]);

    vibeMock.failInit = false;
    await service.sendPushNotification('t', 'b', ['user-1']);
    expect(vibeMock.sent).toHaveLength(1);
  });
});
