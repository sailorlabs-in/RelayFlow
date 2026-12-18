import { ErrorCodes } from '@chat-app/shared-constants';
import type { Queue } from 'bullmq';
import { createHash, randomUUID } from 'crypto';

import { EmailService } from '../../src/app/email/services/email.service';

import {
  api,
  cookieNamed,
  cookiesFrom,
  data,
  setCookieMap,
} from '../utils/http';
import { createTestApp, QueueNames, type TestApp } from '../utils/test-app';
import {
  createUser,
  DEFAULT_PASSWORD,
  encryptPassword,
  findUserRow,
  login,
  otpFromEmail,
  registerUser,
  uniqueIdentity,
  updateUserRow,
} from '../utils/users';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The queue instance EmailService writes to. Several modules register the
 * emails queue, so t.queue() may resolve a different instance.
 */
const emailsQueue = (t: TestApp): Queue =>
  (t.app.get(EmailService) as unknown as { emailsQueue: Queue }).emailsQueue;

describe('Auth (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  describe('POST /auth/register', () => {
    it('creates an unverified account and queues the verification email', async () => {
      const identity = uniqueIdentity('reg');

      const res = await api(t, 'post', '/auth/register', null, {
        ...identity,
        password: encryptPassword(t, DEFAULT_PASSWORD),
      }).expect(201);

      const user = data(res);
      expect(user).toMatchObject({
        email: identity.email,
        username: identity.username,
        displayName: identity.displayName,
        isVerified: false,
      });
      const row = await findUserRow(t, user.id);
      expect(row?.passwordHash).toMatch(/^\$argon2id\$/);

      const [job] = await t.jobs(QueueNames.EMAILS, 'send-verification-email');
      expect(job.data).toMatchObject({
        email: identity.email,
        displayName: identity.displayName,
        otp: expect.stringMatching(/^\d{6}$/),
      });
      expect(await t.redis.getClient().get(`otp:verification:${user.id}`)).toBe(
        job.data.otp,
      );
    });

    it('rejects a duplicate email', async () => {
      const first = await registerUser(t);

      const res = await api(t, 'post', '/auth/register', null, {
        ...uniqueIdentity(),
        email: first.email,
        password: encryptPassword(t, DEFAULT_PASSWORD),
      }).expect(409);

      expect(res.body).toMatchObject({
        success: false,
        errorCode: ErrorCodes.EMAIL_EXISTS,
      });
    });

    it('rejects a username that is taken', async () => {
      const first = await registerUser(t);

      const res = await api(t, 'post', '/auth/register', null, {
        ...uniqueIdentity(),
        username: first.username,
        password: encryptPassword(t, DEFAULT_PASSWORD),
      }).expect(409);

      expect(res.body.errorCode).toBe(ErrorCodes.USERNAME_TAKEN);
    });

    it('rejects a password that is not ciphertext for the server key', async () => {
      const res = await api(t, 'post', '/auth/register', null, {
        ...uniqueIdentity(),
        password: 'plain-text-password',
      }).expect(400);

      expect(res.body.errorCode).toBe(ErrorCodes.UNREADABLE_PASSWORD);
    });

    it('still registers when the verification email cannot be queued', async () => {
      jest
        .spyOn(emailsQueue(t), 'add')
        .mockRejectedValueOnce(new Error('redis down'));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      const identity = uniqueIdentity('noemail');
      const res = await api(t, 'post', '/auth/register', null, {
        ...identity,
        password: encryptPassword(t, DEFAULT_PASSWORD),
      }).expect(201);

      expect(data(res).email).toBe(identity.email);
    });
  });

  describe('POST /auth/verify-email', () => {
    it('verifies the account and starts a persistent cookie session', async () => {
      const user = await registerUser(t);
      const otp = await otpFromEmail(t, 'send-verification-email', user.email);
      const deviceId = randomUUID();

      const res = await api(t, 'post', '/auth/verify-email', null, {
        email: user.email,
        otp,
        deviceId,
        keepMeSignedIn: true,
      })
        .set('User-Agent', 'e2e-agent')
        .set('X-Forwarded-For', '203.0.113.9, 10.0.0.1')
        .expect(200);

      expect(data(res).user).toMatchObject({ id: user.id, isVerified: true });
      // Tokens never appear in the body.
      expect(JSON.stringify(res.body)).not.toMatch(/accessToken|refreshToken/);

      const cookies = setCookieMap(res);
      expect(cookies.rf_at).toMatch(/^rf_at=s%3A/);
      expect(cookies.rf_at).toMatch(/Path=\//);
      expect(cookies.rf_at).toMatch(/HttpOnly/);
      expect(cookies.rf_at).toMatch(/SameSite=Lax/);
      expect(cookies.rf_at).toMatch(/Priority=High/);
      expect(cookies.rf_at).toMatch(/Max-Age=900/);
      expect(cookies.rf_rt).toMatch(/Path=\/api\/auth/);
      expect(cookies.rf_rt).toMatch(/Max-Age=604800/);
      expect(cookies.rf_rt).toMatch(/Expires=/);

      const row = await findUserRow(t, user.id);
      const devices = JSON.parse(row?.loggedInDevices ?? '[]');
      expect(devices).toEqual([
        expect.objectContaining({
          deviceId,
          userAgent: 'e2e-agent',
          ip: '203.0.113.9',
        }),
      ]);
    });

    it('starts a short-term session without Max-Age when keepMeSignedIn is off', async () => {
      const user = await registerUser(t);
      const otp = await otpFromEmail(t, 'send-verification-email', user.email);

      const res = await api(t, 'post', '/auth/verify-email', null, {
        email: user.email,
        otp,
        keepMeSignedIn: 'false',
      }).expect(200);

      const cookies = setCookieMap(res);
      expect(cookies.rf_at).not.toMatch(/Max-Age|Expires/);
      expect(cookies.rf_rt).not.toMatch(/Max-Age|Expires/);
      // Without a client device id the server makes one up.
      const row = await findUserRow(t, user.id);
      expect(JSON.parse(row?.loggedInDevices ?? '[]')[0].deviceId).toMatch(
        /^[0-9a-f-]{36}$/,
      );
    });

    it('rejects a wrong code', async () => {
      const user = await registerUser(t);

      const res = await api(t, 'post', '/auth/verify-email', null, {
        email: user.email,
        otp: '000000',
      }).expect(400);

      expect(res.body.errorCode).toBe(ErrorCodes.INVALID_VERIFICATION_CODE);
    });

    it('deletes the account when the code has expired', async () => {
      const user = await registerUser(t);
      await t.redis.getClient().del(`otp:verification:${user.id}`);

      const res = await api(t, 'post', '/auth/verify-email', null, {
        email: user.email,
        otp: '123456',
      });

      expect(res.body.errorCode).toBe(ErrorCodes.VERIFICATION_EXPIRED);
      expect(await findUserRow(t, user.id)).toBeNull();
    });

    it('signs an already verified user straight in', async () => {
      const user = await createUser(t);

      const res = await api(t, 'post', '/auth/verify-email', null, {
        email: user.email,
        otp: 'ignored',
      }).expect(200);

      expect(data(res).user.id).toBe(user.id);
      expect(setCookieMap(res).rf_at).toBeDefined();
    });

    it('answers 404 for an unknown email', async () => {
      const res = await api(t, 'post', '/auth/verify-email', null, {
        email: 'nobody@e2e.relayflow.test',
        otp: '123456',
      }).expect(404);

      expect(res.body.errorCode).toBe(ErrorCodes.USER_NOT_FOUND);
    });
  });

  describe('POST /auth/resend-verification', () => {
    it('issues a new code for an unverified account', async () => {
      const user = await registerUser(t);
      const first = await otpFromEmail(
        t,
        'send-verification-email',
        user.email,
      );

      const res = await api(t, 'post', '/auth/resend-verification', null, {
        email: user.email,
      }).expect(200);

      expect(data(res)).toEqual({ success: true });
      const jobs = (
        await t.jobs(QueueNames.EMAILS, 'send-verification-email')
      ).filter((job) => job.data.email === user.email);
      expect(jobs).toHaveLength(2);
      const stored = await t.redis
        .getClient()
        .get(`otp:verification:${user.id}`);
      expect(stored).toBe(jobs[0].data.otp);
      expect(typeof first).toBe('string');
    });

    it('rejects a verified account and an unknown email', async () => {
      const user = await createUser(t);

      const verified = await api(t, 'post', '/auth/resend-verification', null, {
        email: user.email,
      });
      expect(verified.body.errorCode).toBe(ErrorCodes.EMAIL_ALREADY_VERIFIED);

      const unknown = await api(t, 'post', '/auth/resend-verification', null, {
        email: 'ghost@e2e.relayflow.test',
      }).expect(404);
      expect(unknown.body.errorCode).toBe(ErrorCodes.USER_NOT_FOUND);
    });
  });

  describe('POST /auth/login', () => {
    it('signs in with email or username and authorizes later requests', async () => {
      const user = await createUser(t);

      const byEmail = await login(t, user, { keepMeSignedIn: true });
      expect(byEmail.res.status).toBe(200);
      expect(data(byEmail.res).user.id).toBe(user.id);

      const byUsername = await api(t, 'post', '/auth/login', null, {
        email: user.username,
        password: encryptPassword(t, user.password),
      }).expect(200);
      expect(data(byUsername).user.id).toBe(user.id);

      const me = await api(t, 'get', '/users/me', {
        cookies: byEmail.cookies,
      }).expect(200);
      expect(data(me).id).toBe(user.id);
    });

    it('answers 401 for a wrong password, an unknown user or bad ciphertext', async () => {
      const user = await createUser(t);

      const wrong = await login(t, { ...user, password: 'not-it' });
      expect(wrong.res.status).toBe(401);
      expect(wrong.res.body.errorCode).toBe(ErrorCodes.INVALID_CREDENTIALS);

      const unknown = await login(t, {
        email: 'missing@e2e.relayflow.test',
        password: 'whatever',
      });
      expect(unknown.res.status).toBe(401);

      const garbage = await api(t, 'post', '/auth/login', null, {
        email: user.email,
        password: 'not-base64-ciphertext',
      }).expect(401);
      expect(garbage.body.errorCode).toBe(ErrorCodes.INVALID_CREDENTIALS);
    });

    it('asks an unverified account to verify first', async () => {
      const user = await registerUser(t);

      const { res } = await login(t, user);

      expect(res.status).toBe(200);
      expect(data(res)).toEqual({
        requiresVerification: true,
        email: user.email,
      });
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('removes an unverified account older than a day', async () => {
      const user = await registerUser(t);
      await updateUserRow(t, user.id, {
        createdAt: new Date(Date.now() - 2 * DAY_MS),
      });

      const { res } = await login(t, user);

      expect(res.body.errorCode).toBe(ErrorCodes.VERIFICATION_EXPIRED);
      expect(await findUserRow(t, user.id)).toBeNull();
    });

    it('upgrades a legacy SHA-256 hash to Argon2id on a correct login', async () => {
      const user = await createUser(t);
      const salt = 'a'.repeat(32);
      const legacy = `${salt}:${createHash('sha256')
        .update(salt + user.password)
        .digest('hex')}`;
      await updateUserRow(t, user.id, { passwordHash: legacy });

      const { res } = await login(t, user);

      expect(res.status).toBe(200);
      const row = await findUserRow(t, user.id);
      expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    });

    it('rejects a stored hash in an unknown format', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, { passwordHash: 'not-a-hash' });

      const { res } = await login(t, user);

      expect(res.status).toBe(401);
    });
  });

  describe('two-factor authentication', () => {
    it('requires a mailed code, then signs in', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, { isTwoFactorEnabled: true });

      const { res, deviceId } = await login(t, user);
      expect(data(res)).toEqual({
        requires2FA: true,
        userId: user.id,
        email: user.email,
      });
      const otp = await otpFromEmail(t, 'send-2fa-email', user.email);

      const wrong = await api(t, 'post', '/auth/verify-2fa', null, {
        userId: user.id,
        otp: '000000',
        deviceId,
      });
      expect(wrong.body.errorCode).toBe(ErrorCodes.INVALID_TWO_FACTOR_CODE);

      const ok = await api(t, 'post', '/auth/verify-2fa', null, {
        userId: user.id,
        otp,
        deviceId,
      }).expect(200);
      expect(data(ok).user.id).toBe(user.id);
      expect(setCookieMap(ok).rf_at).toBeDefined();

      // The code is single use.
      const reused = await api(t, 'post', '/auth/verify-2fa', null, {
        userId: user.id,
        otp,
        deviceId,
      });
      expect(reused.body.errorCode).toBe(ErrorCodes.TWO_FACTOR_CODE_EXPIRED);
    });

    it('skips the code on a remembered device when only new devices need it', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, {
        isTwoFactorEnabled: true,
        twoFactorOnlyNewDevice: true,
      });

      const first = await login(t, user);
      expect(data(first.res).requires2FA).toBe(true);
      const otp = await otpFromEmail(t, 'send-2fa-email', user.email);
      await api(t, 'post', '/auth/verify-2fa', null, {
        userId: user.id,
        otp,
        deviceId: first.deviceId,
        rememberDevice: true,
      }).expect(200);

      const again = await login(t, user, { deviceId: first.deviceId });
      expect(data(again.res).user.id).toBe(user.id);

      const otherDevice = await login(t, user);
      expect(data(otherDevice.res).requires2FA).toBe(true);
    });

    it('treats a corrupt remembered-devices list as empty', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, {
        isTwoFactorEnabled: true,
        twoFactorOnlyNewDevice: true,
        rememberedDevices: '{not json',
      });
      const notArray = await login(t, user, { deviceId: 'device-a' });
      expect(data(notArray.res).requires2FA).toBe(true);

      await updateUserRow(t, user.id, { rememberedDevices: '{"a":1}' });
      const objectList = await login(t, user, { deviceId: 'device-a' });
      expect(data(objectList.res).requires2FA).toBe(true);
    });

    it('still asks for the code when the 2FA email cannot be queued', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, { isTwoFactorEnabled: true });
      jest
        .spyOn(emailsQueue(t), 'add')
        .mockRejectedValueOnce(new Error('queue down'));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      const { res } = await login(t, user);

      expect(data(res).requires2FA).toBe(true);
    });

    it('answers 404 for an unknown user', async () => {
      const res = await api(t, 'post', '/auth/verify-2fa', null, {
        userId: randomUUID(),
        otp: '123456',
      }).expect(404);

      expect(res.body.errorCode).toBe(ErrorCodes.USER_NOT_FOUND);
    });
  });

  describe('session cookies and JwtAuthGuard', () => {
    it('rejects requests without, with unsigned or with tampered cookies', async () => {
      const user = await createUser(t);
      const access = cookieNamed(user.cookies, 'rf_at');

      const none = await api(t, 'get', '/users/me').expect(401);
      expect(none.body.errorCode).toBe(ErrorCodes.NOT_AUTHENTICATED);

      const raw = decodeURIComponent(access.slice('rf_at='.length));
      const unsigned = await api(t, 'get', '/users/me', {
        cookies: [`rf_at=${raw.slice(2).split('.').slice(0, 3).join('.')}`],
      }).expect(401);
      expect(unsigned.body.errorCode).toBe(ErrorCodes.NOT_AUTHENTICATED);

      const tampered = await api(t, 'get', '/users/me', {
        cookies: [`${access}x`],
      }).expect(401);
      expect(tampered.body.errorCode).toBe(ErrorCodes.NOT_AUTHENTICATED);

      // Ignores an Authorization header entirely.
      await api(t, 'get', '/users/me')
        .set('Authorization', `Bearer ${raw}`)
        .expect(401);
    });

    it('rejects a refresh token presented as the access cookie', async () => {
      const user = await createUser(t);
      const refresh = cookieNamed(user.cookies, 'rf_rt');

      const res = await api(t, 'get', '/users/me', {
        cookies: [refresh.replace(/^rf_rt=/, 'rf_at=')],
      }).expect(401);

      expect(res.body.errorCode).toBe(ErrorCodes.INVALID_ACCESS_TOKEN);
    });

    it('rejects the token once its device was removed, and when the user is gone', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, { loggedInDevices: '[]' });

      const revoked = await api(t, 'get', '/users/me', user).expect(401);
      expect(revoked.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);

      await updateUserRow(t, user.id, { loggedInDevices: 'not json' });
      const corrupt = await api(t, 'get', '/users/me', user).expect(401);
      expect(corrupt.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);

      await updateUserRow(t, user.id, { loggedInDevices: '{"x":1}' });
      const notList = await api(t, 'get', '/users/me', user).expect(401);
      expect(notList.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);

      const other = await createUser(t);
      await t.dataSource.query('DELETE FROM "user" WHERE id = $1', [other.id]);
      await t.redis.getClient().del(`user:profile:${other.id}`);
      const gone = await api(t, 'get', '/users/me', other).expect(401);
      expect(gone.body.errorCode).toBe(ErrorCodes.INVALID_ACCESS_TOKEN);
    });

    // KNOWN BUG: validateTokenAndSession passes { loggedInDevices } to
    // UsersService.updateProfile, which only copies whitelisted fields, so the
    // device's lastActive/IP are never saved. Switch to `it` once fixed.
    it.failing(
      'records the last active time and IP of the device',
      async () => {
        const user = await createUser(t);
        const stale = new Date(Date.now() - 60_000).toISOString();
        await updateUserRow(t, user.id, {
          loggedInDevices: JSON.stringify([
            {
              deviceId: user.deviceId,
              userAgent: 'x',
              ip: '198.51.100.1',
              lastActive: stale,
            },
          ]),
        });

        await api(t, 'get', '/users/me', user).expect(200);

        const row = await findUserRow(t, user.id);
        const [device] = JSON.parse(row?.loggedInDevices ?? '[]');
        expect(device.lastActive).not.toBe(stale);
        expect(device.ip).not.toBe('198.51.100.1');
      },
    );
  });

  describe('POST /auth/refresh', () => {
    it('rotates the refresh token and issues a new access token', async () => {
      const user = await createUser(t);

      const res = await api(t, 'post', '/auth/refresh', user).expect(200);

      expect(data(res)).toEqual({ success: true });
      const next = cookiesFrom(res);
      expect(next.find((c) => c.startsWith('rf_rt='))).not.toBe(
        user.cookies.find((c) => c.startsWith('rf_rt=')),
      );
      await api(t, 'get', '/users/me', { cookies: next }).expect(200);
    });

    it('keeps the session end fixed and the short-term choice on rotation', async () => {
      const user = await createUser(t, { keepMeSignedIn: false });

      const res = await api(t, 'post', '/auth/refresh', user).expect(200);

      const cookies = setCookieMap(res);
      expect(cookies.rf_rt).not.toMatch(/Max-Age/);
      expect(cookies.rf_at).not.toMatch(/Max-Age/);
    });

    it('allows a just-rotated token for parallel tabs, then revokes on reuse', async () => {
      const user = await createUser(t);
      const rotated = await api(t, 'post', '/auth/refresh', user).expect(200);

      // Within the grace window: new access token, refresh cookie untouched.
      const grace = await api(t, 'post', '/auth/refresh', user).expect(200);
      const graceCookies = setCookieMap(grace);
      expect(graceCookies.rf_at).toBeDefined();
      expect(graceCookies.rf_rt).toBeUndefined();

      // After the grace window the old token is a reuse: the session ends.
      const now = Date.now();
      jest.spyOn(Date, 'now').mockReturnValue(now + 11_000);
      const reused = await api(t, 'post', '/auth/refresh', user).expect(401);
      expect(reused.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);
      expect(setCookieMap(reused).rf_at).toMatch(/rf_at=;/);
      jest.restoreAllMocks();

      // Even the newest token no longer works.
      const latest = await api(t, 'post', '/auth/refresh', {
        cookies: cookiesFrom(rotated),
      }).expect(401);
      expect(latest.body.errorCode).toBe(ErrorCodes.SESSION_EXPIRED);
    });

    it('answers session-expired without a refresh cookie or with a bad one', async () => {
      const none = await api(t, 'post', '/auth/refresh').expect(401);
      expect(none.body.errorCode).toBe(ErrorCodes.SESSION_EXPIRED);
      expect(setCookieMap(none).rf_rt).toMatch(/rf_rt=;/);

      const user = await createUser(t);
      const access = cookieNamed(user.cookies, 'rf_at');
      const wrongType = await api(t, 'post', '/auth/refresh', {
        cookies: [access.replace(/^rf_at=/, 'rf_rt=')],
      }).expect(401);
      expect(wrongType.body.errorCode).toBe(ErrorCodes.SESSION_EXPIRED);
    });

    it('revokes when the device or the user no longer exists', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, { loggedInDevices: null as never });

      const noDevice = await api(t, 'post', '/auth/refresh', user).expect(401);
      expect(noDevice.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);

      const other = await createUser(t);
      await updateUserRow(t, other.id, { loggedInDevices: 'broken' });
      const corrupt = await api(t, 'post', '/auth/refresh', other).expect(401);
      expect(corrupt.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);

      const gone = await createUser(t);
      await t.dataSource.query('DELETE FROM "user" WHERE id = $1', [gone.id]);
      await t.redis.getClient().del(`user:profile:${gone.id}`);
      const deleted = await api(t, 'post', '/auth/refresh', gone).expect(401);
      expect(deleted.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);
    });
  });

  describe('POST /auth/logout', () => {
    it('ends the device session and clears both cookies', async () => {
      const user = await createUser(t);

      const res = await api(t, 'post', '/auth/logout', user).expect(200);

      expect(data(res)).toEqual({ success: true });
      const cleared = setCookieMap(res);
      expect(cleared.rf_at).toMatch(/rf_at=;/);
      expect(cleared.rf_rt).toMatch(/rf_rt=;.*Path=\/api\/auth/);
      const me = await api(t, 'get', '/users/me', user).expect(401);
      expect(me.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);
      const refresh = await api(t, 'post', '/auth/refresh', user).expect(401);
      expect(refresh.body.errorCode).toBe(ErrorCodes.SESSION_REVOKED);
    });

    it('works with only the refresh cookie, and with no cookie at all', async () => {
      const user = await createUser(t);
      const refreshOnly = user.cookies.filter((c) => c.startsWith('rf_rt='));

      await api(t, 'post', '/auth/logout', { cookies: refreshOnly }).expect(
        200,
      );
      await api(t, 'get', '/users/me', user).expect(401);

      const anonymous = await api(t, 'post', '/auth/logout').expect(200);
      expect(data(anonymous)).toEqual({ success: true });
    });
  });

  describe('password reset', () => {
    it('mails a reset token and sets the new password', async () => {
      const user = await createUser(t);

      await api(t, 'post', '/auth/forgot-password', null, {
        email: user.email,
      }).expect(200);
      const [job] = (
        await t.jobs(QueueNames.EMAILS, 'send-reset-password-email')
      ).filter((j) => j.data.email === user.email);
      expect(job.data.token).toMatch(/^[0-9a-f]{64}$/);

      const res = await api(t, 'post', '/auth/reset-password', null, {
        token: job.data.token,
        password: encryptPassword(t, 'Brand-New-Pass#9'),
      }).expect(200);
      expect(data(res)).toEqual({ success: true });

      expect((await login(t, user)).res.status).toBe(401);
      const fresh = await login(t, { ...user, password: 'Brand-New-Pass#9' });
      expect(fresh.res.status).toBe(200);

      // The token cannot be used twice.
      const again = await api(t, 'post', '/auth/reset-password', null, {
        token: job.data.token,
        password: encryptPassword(t, 'Another-Pass#1'),
      });
      expect(again.body.errorCode).toBe(ErrorCodes.INVALID_RESET_LINK);
    });

    it('answers success for unknown emails and survives a queue failure', async () => {
      const unknown = await api(t, 'post', '/auth/forgot-password', null, {
        email: 'nobody-here@e2e.relayflow.test',
      }).expect(200);
      expect(data(unknown)).toEqual({ success: true });

      const user = await createUser(t);
      jest
        .spyOn(emailsQueue(t), 'add')
        .mockRejectedValueOnce(new Error('queue down'));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      await api(t, 'post', '/auth/forgot-password', null, {
        email: user.email,
      }).expect(200);
    });

    it('rejects an expired token and unreadable passwords', async () => {
      const user = await createUser(t);
      await updateUserRow(t, user.id, {
        resetPasswordToken: 'expired-token-e2e',
        resetPasswordExpiresAt: new Date(Date.now() - 1000),
      });

      const expired = await api(t, 'post', '/auth/reset-password', null, {
        token: 'expired-token-e2e',
        password: encryptPassword(t, 'Whatever#1'),
      });
      expect(expired.body.errorCode).toBe(ErrorCodes.RESET_LINK_EXPIRED);

      const unreadable = await api(t, 'post', '/auth/reset-password', null, {
        token: 'expired-token-e2e',
        password: 'plain',
      }).expect(400);
      expect(unreadable.body.errorCode).toBe(ErrorCodes.UNREADABLE_PASSWORD);
    });
  });
});
