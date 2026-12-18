import { User } from '@chat-app/database';
import { constants, publicEncrypt, randomUUID } from 'crypto';

import { api, cookiesFrom, data } from './http';
import { QueueNames, type TestApp } from './test-app';

export const DEFAULT_PASSWORD = 'CorrectHorse!42';

export interface TestUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  password: string;
  deviceId: string;
  cookies: string[];
}

/** RSA-OAEP (SHA-256) encryption, exactly as chat-web does it. */
export const encryptPassword = (t: TestApp, plain: string): string =>
  publicEncrypt(
    {
      key: t.publicKey,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(plain, 'utf8'),
  ).toString('base64');

let counter = 0;
/**
 * Writes columns straight to the user row and drops the cached profile
 * (UsersService caches users in Redis under user:profile:<id>).
 */
export async function updateUserRow(
  t: TestApp,
  userId: string,
  changes: Partial<User>,
): Promise<void> {
  await t.dataSource
    .getRepository(User)
    .update({ id: userId }, changes as never);
  await t.redis.getClient().del(`user:profile:${userId}`);
}

/** Reads the user row (bypassing the cache). */
export const findUserRow = (t: TestApp, userId: string) =>
  t.dataSource.getRepository(User).findOne({ where: { id: userId } });

/** Unique, lowercase identity for a new account. */
export const uniqueIdentity = (prefix = 'user') => {
  counter += 1;
  const tag =
    `${prefix}${Date.now().toString(36)}${counter}${randomUUID().slice(0, 4)}`
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  return {
    email: `${tag}@e2e.relayflow.test`,
    username: tag.slice(0, 30),
    displayName: `${prefix} ${counter}`,
  };
};

/** The OTP from the most recent queued email of `jobName` sent to `email`. */
export async function otpFromEmail(
  t: TestApp,
  jobName: 'send-verification-email' | 'send-2fa-email',
  email: string,
): Promise<string> {
  const jobs = await t.jobs(QueueNames.EMAILS, jobName);
  const job = jobs.find((j) => j.data.email === email);
  if (!job) {
    throw new Error(`No ${jobName} job queued for ${email}`);
  }
  return job.data.otp;
}

/** Registers through the API only (account stays unverified). */
export async function registerUser(
  t: TestApp,
  overrides: Partial<{
    email: string;
    username: string;
    displayName: string;
    password: string;
  }> = {},
) {
  const identity = { ...uniqueIdentity(), ...overrides };
  const password = overrides.password ?? DEFAULT_PASSWORD;
  const res = await api(t, 'post', '/auth/register', null, {
    email: identity.email,
    username: identity.username,
    displayName: identity.displayName,
    password: encryptPassword(t, password),
  }).expect(201);
  return { ...identity, password, id: data(res).id as string };
}

/**
 * Creates a verified, signed-in user through the real flow: register, read
 * the OTP from the queued verification email, verify-email (sets cookies).
 */
export async function createUser(
  t: TestApp,
  options: Partial<{
    prefix: string;
    displayName: string;
    role: 'admin' | 'user';
    keepMeSignedIn: boolean;
  }> = {},
): Promise<TestUser> {
  const identity = uniqueIdentity(options.prefix);
  const registered = await registerUser(t, {
    ...identity,
    ...(options.displayName ? { displayName: options.displayName } : {}),
  });
  const otp = await otpFromEmail(t, 'send-verification-email', identity.email);
  const deviceId = randomUUID();
  const res = await api(t, 'post', '/auth/verify-email', null, {
    email: registered.email,
    otp,
    deviceId,
    keepMeSignedIn: options.keepMeSignedIn ?? true,
  }).expect(200);

  if (options.role === 'admin') {
    await updateUserRow(t, registered.id, { role: 'admin' });
  }

  return {
    id: registered.id,
    email: registered.email,
    username: registered.username,
    displayName: registered.displayName,
    password: registered.password,
    deviceId,
    cookies: cookiesFrom(res),
  };
}

/** Signs an existing user in on a fresh device. */
export async function login(
  t: TestApp,
  user: Pick<TestUser, 'email' | 'password'>,
  extra: Record<string, unknown> = {},
) {
  const deviceId = (extra.deviceId as string) ?? randomUUID();
  const res = await api(t, 'post', '/auth/login', null, {
    email: user.email,
    password: encryptPassword(t, user.password),
    deviceId,
    ...extra,
  });
  return { res, deviceId, cookies: cookiesFrom(res) };
}

/** Makes `a` and `b` friends through the API; returns the friendship. */
export async function befriend(t: TestApp, a: TestUser, b: TestUser) {
  const request = data(
    await api(t, 'post', '/users/friends/request', a, {
      emailOrUsername: b.username,
    }).expect(201),
  );
  if (request.status === 'accepted') {
    return request;
  }
  return data(
    await api(
      t,
      'post',
      `/users/friends/requests/${request.id}/accept`,
      b,
    ).expect(201),
  );
}
