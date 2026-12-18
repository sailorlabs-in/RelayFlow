import { ErrorCodes } from '@chat-app/shared-constants';
import { constants, privateDecrypt } from 'crypto';

import { CryptoService } from '../../src/app/crypto/services/crypto.service';
import request from 'supertest';

import { api, data, liveCookies, type Caller } from '../utils/http';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, encryptPassword, login } from '../utils/users';
import { PipelineFixtureModule } from './pipeline-fixture';

/** GET outside the /api prefix (Swagger, Bull Board). */
const raw = (t: TestApp, path: string, caller?: Caller) => {
  const req = request(t.server).get(path);
  return caller?.cookies ? req.set('Cookie', liveCookies(caller.cookies)) : req;
};

const basic = (user: string, pass: string) =>
  `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

describe('HTTP platform: pipeline, crypto, docs, dashboards (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ imports: [PipelineFixtureModule] });
  });

  afterAll(async () => {
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  describe('response envelope and errors', () => {
    it('wraps successful responses and echoes the request id', async () => {
      const res = await api(t, 'get', '/__e2e/null')
        .set('x-request-id', 'req-e2e-1')
        .expect(200);

      expect(res.body).toEqual({
        success: true,
        data: null,
        timestamp: expect.any(String),
      });
      expect(res.headers['x-request-id']).toBe('req-e2e-1');
    });

    it('strips secret user fields from any response, at any depth', async () => {
      const res = await api(t, 'get', '/__e2e/secrets').expect(200);

      const body = res.text;
      for (const field of [
        'passwordHash',
        'resetPasswordToken',
        'resetPasswordExpiresAt',
        'rememberedDevices',
      ]) {
        expect(body).not.toContain(field);
      }
      expect(data(res)).toMatchObject({
        user: { id: 'row' },
        list: [{ keep: 1 }, 'text', 7],
        shared: [{ id: 'shared' }, { id: 'shared' }],
        bare: {},
        when: '2026-01-02T03:04:05.000Z',
      });
    });

    it('answers unknown routes with common.not-found', async () => {
      const res = await api(t, 'get', '/does-not-exist')
        .set('x-request-id', 'req-404')
        .expect(404);

      expect(res.body).toMatchObject({
        success: false,
        statusCode: 404,
        errorCode: ErrorCodes.NOT_FOUND,
        path: '/api/does-not-exist',
        correlationId: 'req-404',
        timestamp: expect.any(String),
      });
    });

    it('maps invalid JSON to common.invalid-json', async () => {
      const res = await api(t, 'post', '/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email": ')
        .expect(400);

      expect(res.body).toMatchObject({
        success: false,
        errorCode: ErrorCodes.INVALID_JSON,
      });
    });

    it('maps an oversized body to common.payload-too-large', async () => {
      const res = await api(t, 'post', '/auth/login')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ email: 'x'.repeat(200 * 1024) }))
        .expect(413);

      expect(res.body.errorCode).toBe(ErrorCodes.PAYLOAD_TOO_LARGE);
    });

    it('reports DTO validation failures with field-level errors', async () => {
      const res = await api(t, 'post', '/__e2e/validate', null, {
        email: 'not-an-email',
        age: 0,
        address: { city: 'x' },
        extra: true,
      }).expect(400);

      expect(res.body).toMatchObject({
        errorCode: ErrorCodes.VALIDATION_ERROR,
        message: expect.any(String),
      });
      const fields = res.body.errors.map((e: { field: string }) => e.field);
      expect(fields).toEqual(
        expect.arrayContaining(['email', 'age', 'address.city', 'extra']),
      );
    });

    it('transforms and passes a valid DTO', async () => {
      const res = await api(t, 'post', '/__e2e/validate', null, {
        email: 'ok@e2e.relayflow.test',
        age: 30,
        address: { city: 'Surat' },
      }).expect(201);

      expect(data(res)).toMatchObject({
        received: { email: 'ok@e2e.relayflow.test', age: 30 },
        ageType: 'number',
      });
    });

    it('never leaks internal messages from 5xx errors', async () => {
      const crash = await api(t, 'get', '/__e2e/crash').expect(500);
      expect(crash.body).toMatchObject({
        errorCode: ErrorCodes.INTERNAL_SERVER_ERROR,
        message: 'An internal server error occurred.',
        correlationId: expect.any(String),
      });
      expect(JSON.stringify(crash.body)).not.toContain('secret');
      expect(crash.headers['x-request-id']).toBe(crash.body.correlationId);

      const gateway = await api(t, 'get', '/__e2e/http-500').expect(502);
      expect(gateway.body.errorCode).toBe(ErrorCodes.INTERNAL_SERVER_ERROR);
      expect(gateway.body.message).not.toContain('internal detail');

      const unavailable = await api(t, 'get', '/__e2e/unavailable').expect(503);
      expect(unavailable.body.errorCode).toBe(ErrorCodes.SERVICE_UNAVAILABLE);
    });

    it('maps plain HttpExceptions by status', async () => {
      const teapot = await api(t, 'get', '/__e2e/teapot').expect(418);
      expect(teapot.body).toMatchObject({
        errorCode: ErrorCodes.BAD_REQUEST,
        message: 'first; second',
      });

      const conflict = await api(t, 'get', '/__e2e/object-without-message');
      expect(conflict.status).toBe(409);
      expect(conflict.body.errorCode).toBe(ErrorCodes.CONFLICT);

      const tooMany = await api(t, 'get', '/__e2e/too-many').expect(429);
      expect(tooMany.body).toMatchObject({
        errorCode: ErrorCodes.TOO_MANY_REQUESTS,
        message: 'Too many requests. Please slow down.',
      });
    });

    it('maps body-parser shaped errors that reach the filter', async () => {
      const parse = await api(
        t,
        'get',
        '/__e2e/parser-error?type=entity.parse.failed&status=400',
      ).expect(400);
      expect(parse.body.errorCode).toBe(ErrorCodes.INVALID_JSON);

      const large = await api(
        t,
        'get',
        '/__e2e/parser-error?type=entity.too.large&status=413',
      ).expect(413);
      expect(large.body.errorCode).toBe(ErrorCodes.PAYLOAD_TOO_LARGE);

      const other = await api(
        t,
        'get',
        '/__e2e/parser-error?type=encoding.unsupported&status=415',
      ).expect(415);
      expect(other.body).toMatchObject({
        errorCode: ErrorCodes.BAD_REQUEST,
        message: 'Bad request',
      });

      const forbidden = await api(
        t,
        'get',
        '/__e2e/parser-error?type=whatever&status=403',
      ).expect(403);
      expect(forbidden.body.errorCode).toBe(ErrorCodes.FORBIDDEN);

      const server = await api(
        t,
        'get',
        '/__e2e/parser-error?type=stream.encoding.set&status=500',
      ).expect(500);
      expect(server.body.errorCode).toBe(ErrorCodes.INTERNAL_SERVER_ERROR);
    });
  });

  describe('CORS', () => {
    it('allows configured origins with credentials and ignores others', async () => {
      const allowed = await api(t, 'get', '/crypto/public-key')
        .set('Origin', 'http://allowed.test')
        .expect(200);
      expect(allowed.headers['access-control-allow-origin']).toBe(
        'http://allowed.test',
      );
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const trailingSlash = await api(t, 'get', '/crypto/public-key')
        .set('Origin', 'http://localhost:4000/')
        .expect(200);
      expect(trailingSlash.headers['access-control-allow-origin']).toBe(
        'http://localhost:4000/',
      );

      const denied = await api(t, 'get', '/crypto/public-key')
        .set('Origin', 'http://evil.test')
        .expect(200);
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('crypto', () => {
    it('serves the RSA public key', async () => {
      const res = await api(t, 'get', '/crypto/public-key').expect(200);

      expect(data(res)).toEqual({
        publicKey: t.publicKey,
        algorithm: 'RSA-OAEP-256',
      });
      expect(t.publicKey).toMatch(/^-----BEGIN PUBLIC KEY-----/);
    });

    it('encrypts with the public key outside production', async () => {
      const res = await api(t, 'post', '/crypto/encrypt', null, {
        password: 'swagger-helper',
      }).expect(200);

      const crypto = t.app.get(CryptoService);
      expect(crypto.decryptPassword(data(res).encryptedPassword)).toBe(
        'swagger-helper',
      );
    });

    it('hides the encrypt helper in production and for bad input', async () => {
      const missing = await api(t, 'post', '/crypto/encrypt', null, {}).expect(
        404,
      );
      expect(missing.body.errorCode).toBe(ErrorCodes.NOT_FOUND);

      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        await api(t, 'post', '/crypto/encrypt', null, {
          password: 'x',
        }).expect(404);
      } finally {
        process.env.NODE_ENV = previous;
      }
    });

    it('accepts URL-safe base64 and whitespace in ciphertext', async () => {
      const user = await createUser(t);
      const urlSafe = encryptPassword(t, user.password)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      const wrapped = `${urlSafe.slice(0, 40)}\n ${urlSafe.slice(40)}`;

      const res = await api(t, 'post', '/auth/login', null, {
        email: user.email,
        password: wrapped,
      }).expect(200);

      expect(data(res).user.id).toBe(user.id);
    });

    it('treats empty, oversized and non-string ciphertext as unreadable', async () => {
      const crypto = t.app.get(CryptoService);

      expect(crypto.decryptPassword('')).toBeNull();
      expect(crypto.decryptPassword(42)).toBeNull();
      expect(crypto.decryptPassword('A'.repeat(4096))).toBeNull();
      // Valid ciphertext of an empty string decrypts to nothing.
      expect(crypto.decryptPassword(crypto.encryptPassword(''))).toBeNull();
      const encrypted = crypto.encryptPassword('round-trip');
      expect(
        privateDecrypt(
          {
            key: (crypto as unknown as { privateKey: string }).privateKey,
            padding: constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: 'sha256',
          },
          Buffer.from(encrypted, 'base64'),
        ).toString(),
      ).toBe('round-trip');
    });
  });

  describe('Swagger docs', () => {
    it('requires basic auth', async () => {
      const res = await raw(t, '/docs').expect(401);
      expect(res.headers['www-authenticate']).toMatch(/Basic/);

      await raw(t, '/docs-json')
        .set('Authorization', basic('e2e-swagger', 'wrong'))
        .expect(401);
      await raw(t, '/docs-json').set('Authorization', 'Bearer abc').expect(401);
    });

    it('serves the OpenAPI document with the right credentials', async () => {
      const res = await raw(t, '/docs-json')
        .set('Authorization', basic('e2e-swagger', 'e2e-swagger-pass'))
        .expect(200);

      expect(res.body.info.title).toBe('RelayFlow REST API');
      expect(Object.keys(res.body.paths)).toEqual(
        expect.arrayContaining(['/api/auth/login', '/api/health']),
      );
    });
  });

  describe('Bull Board (/admin/queues)', () => {
    it('rejects anonymous requests and wrong credentials', async () => {
      const res = await raw(t, '/api/admin/queues').expect(401);
      expect(res.headers['www-authenticate']).toMatch(/BullMQ Dashboard/);

      await raw(t, '/api/admin/queues')
        .set('Authorization', basic('e2e-board', 'nope'))
        .expect(401);
    });

    it('opens with basic auth', async () => {
      await raw(t, '/api/admin/queues')
        .set('Authorization', basic('e2e-board', 'e2e-board-pass'))
        .expect(200);
    });

    it('opens for a platform admin session but not for a regular user', async () => {
      const admin = await createUser(t, { role: 'admin' });
      const regular = await createUser(t);

      await raw(t, '/api/admin/queues', admin).expect(200);
      await raw(t, '/api/admin/queues', regular).expect(401);
      await raw(t, '/api/admin/queues', {
        cookies: ['rf_at=s%3Agarbage.sig'],
      }).expect(401);
    });
  });

  describe('throttling', () => {
    let throttled: TestApp;

    beforeAll(async () => {
      throttled = await createTestApp({ realThrottler: true });
    });

    afterAll(async () => {
      await throttled.close();
    });

    it('limits sign-in attempts per client and answers 429', async () => {
      const user = await createUser(throttled);
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        statuses.push(
          (await login(throttled, { ...user, password: 'wrong' })).res.status,
        );
      }

      expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
      expect(statuses[5]).toBe(429);
      const blocked = await login(throttled, user);
      expect(blocked.res.body).toMatchObject({
        errorCode: ErrorCodes.TOO_MANY_REQUESTS,
        message: 'Too many requests. Please slow down.',
      });
    });
  });
});
