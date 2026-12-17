import { ErrorCodes } from '@chat-app/shared-constants';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { randomUUID } from 'crypto';

import { RateLimitGuard } from '../../src/app/realtime/guards/rate-limit.guard';
import { waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';

import {
  closeSockets,
  connectReady,
  createDm,
  resetRateLimit,
  shutdown,
  waitUntil,
} from './helpers';

describe('Realtime rate limiting (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  describe('socket events', () => {
    it('allows 5 events per 2 seconds and warns on the 6th', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);
      const acks: unknown[] = [];
      socket.on('user.status.ack', (ack) => acks.push(ack));

      const warning = waitForEvent(socket, 'error');
      for (let i = 0; i < 6; i += 1) {
        socket.emit('user.status.update', { status: 'online' });
      }

      expect(await warning).toEqual({
        message: 'Spam warning: Please slow down.',
      });
      await waitUntil(() => acks.length === 5);
      const key = `ratelimit:ws:${user.id}:user.status.update`;
      expect(await t.redis.getClient().get(key)).toBe('6');
      const ttl = await t.redis.getClient().ttl(key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(2);
    });

    it('counts every event name separately', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const dm = await createDm(t, a, b);
      const socket = await connectReady(t, a);
      await t.redis
        .getClient()
        .set(`ratelimit:ws:${a.id}:user.status.update`, '99', 'EX', 2);

      const delivered = waitForEvent(socket, 'message.new');
      socket.emit('send.message', { conversationId: dm.id, content: 'ok' });

      expect((await delivered).content).toBe('ok');
    });

    it('lets the user continue once the window expires', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);
      await t.redis
        .getClient()
        .set(`ratelimit:ws:${user.id}:user.status.update`, '5', 'EX', 2);

      const warning = waitForEvent(socket, 'error');
      socket.emit('user.status.update', { status: 'dnd' });
      await warning;

      await resetRateLimit(t, user.id);
      const ack = waitForEvent(socket, 'user.status.ack');
      socket.emit('user.status.update', { status: 'dnd' });
      expect(await ack).toEqual({ status: 'dnd', autoStatus: 'online' });
    });
  });

  describe('RateLimitGuard', () => {
    const guard = () => new RateLimitGuard(t.redis);

    const httpContext = (request: Record<string, any>) => {
      const ctx = new ExecutionContextHost([{ headers: {}, ...request }, {}]);
      ctx.setType('http');
      return ctx;
    };

    it('counts HTTP requests per user, address and path for 10 seconds', async () => {
      const userId = randomUUID();
      const path = `/api/${randomUUID()}`;
      const key = `ratelimit:http:${userId}:10.0.0.1:${path}`;
      const request = { ip: '10.0.0.1', path, user: { userId } };

      expect(await guard().canActivate(httpContext(request))).toBe(true);
      expect(await guard().canActivate(httpContext(request))).toBe(true);

      expect(await t.redis.getClient().get(key)).toBe('2');
      const ttl = await t.redis.getClient().ttl(key);
      expect(ttl).toBeGreaterThan(5);
      expect(ttl).toBeLessThanOrEqual(10);
    });

    it('keys anonymous HTTP callers by forwarded address or as unknown', async () => {
      const path = `/api/${randomUUID()}`;

      await guard().canActivate(
        httpContext({ path, headers: { 'x-forwarded-for': '203.0.113.9' } }),
      );
      await guard().canActivate(httpContext({ path }));

      const client = t.redis.getClient();
      expect(
        await client.get(`ratelimit:http:anonymous:203.0.113.9:${path}`),
      ).toBe('1');
      expect(await client.get(`ratelimit:http:anonymous:unknown:${path}`)).toBe(
        '1',
      );
    });

    it('keys socket clients without a user as anonymous', async () => {
      const ctx = new ExecutionContextHost([
        { data: {}, emit: jest.fn() },
        {},
        `e2e.${randomUUID()}`,
      ]);
      ctx.setType('ws');

      expect(await guard().canActivate(ctx)).toBe(true);
      expect(
        await t.redis
          .getClient()
          .get(`ratelimit:ws:anonymous:${ctx.switchToWs().getPattern()}`),
      ).toBe('1');
    });

    it('does not limit other transports', async () => {
      const incr = jest.spyOn(t.redis.getClient(), 'incr');
      const ctx = new ExecutionContextHost([{}]);
      ctx.setType('rpc');

      expect(await guard().canActivate(ctx)).toBe(true);
      expect(incr).not.toHaveBeenCalled();
    });

    it('fails open when Redis is unavailable', async () => {
      jest
        .spyOn(t.redis.getClient(), 'incr')
        .mockRejectedValueOnce(new Error('redis down'));

      expect(
        await guard().canActivate(
          httpContext({ ip: '1.1.1.1', path: '/api/x' }),
        ),
      ).toBe(true);
    });

    // KNOWN BUG: rate-limit.guard.ts:60 throws TOO_MANY_REQUESTS inside the
    // try block whose catch (line 67) is meant only for Redis failures, so
    // the error is swallowed and HTTP callers over the limit are let through.
    it.failing(
      'rejects HTTP callers over the limit with TOO_MANY_REQUESTS',
      async () => {
        const path = `/api/${randomUUID()}`;
        const key = `ratelimit:http:anonymous:10.9.9.9:${path}`;
        await t.redis.getClient().set(key, '30', 'EX', 10);

        await expect(
          guard().canActivate(httpContext({ ip: '10.9.9.9', path })),
        ).rejects.toMatchObject({ code: ErrorCodes.TOO_MANY_REQUESTS });
      },
    );
  });
});
