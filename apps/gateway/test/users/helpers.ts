import { Friendship, UpdateNote, User } from '@chat-app/database';
import type { Job } from 'bullmq';

import { UsersService } from '../../src/app/users/services/users.service';
import { api, data } from '../utils/http';
import { QueueNames, type TestApp } from '../utils/test-app';
import { findUserRow, type TestUser } from '../utils/users';

/** The running app's UsersService (same instance the controllers use). */
export const usersService = (t: TestApp): UsersService =>
  t.app.get(UsersService);

/** Asserts the GlobalExceptionFilter error body for `errorCode`. */
export function expectError(
  res: { status: number; body: Record<string, unknown> },
  status: number,
  errorCode: string,
): void {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    statusCode: status,
    errorCode,
  });
}

/** The user's loggedInDevices column, parsed (bypasses the cache). */
export async function devicesOf(
  t: TestApp,
  userId: string,
): Promise<Array<Record<string, any>>> {
  const row = await findUserRow(t, userId);
  return JSON.parse(row?.loggedInDevices ?? '[]');
}

/** Cached profile (`user:profile:<id>`), parsed, or null. */
export async function cachedProfile(
  t: TestApp,
  userId: string,
): Promise<Record<string, any> | null> {
  const raw = await t.redis.getClient().get(`user:profile:${userId}`);
  return raw ? JSON.parse(raw) : null;
}

/** `send-push` jobs whose recipients mention `needle` (a user id). */
export async function pushJobsFor(t: TestApp, needle: string): Promise<Job[]> {
  const jobs = await t.jobs(QueueNames.NOTIFICATIONS, 'send-push');
  return jobs.filter((job) =>
    (job.data.recipients as string[]).some((r) => r.startsWith(needle)),
  );
}

/** Reads a friendship row directly. */
export const findFriendship = (t: TestApp, id: string) =>
  t.dataSource.getRepository(Friendship).findOne({ where: { id } });

/** Inserts an update note directly (author = `author`). */
export async function insertNote(
  t: TestApp,
  author: Pick<TestUser, 'id'>,
  title: string,
  content = `${title} body`,
): Promise<UpdateNote> {
  const repo = t.dataSource.getRepository(UpdateNote);
  return repo.save(repo.create({ title, content, createdBy: author.id }));
}

/** Sends a friend request from `from` to `to`, returns the friendship. */
export async function requestFriend(
  t: TestApp,
  from: TestUser,
  to: Pick<TestUser, 'username'>,
) {
  return data(
    await api(t, 'post', '/users/friends/request', from, {
      emailOrUsername: to.username,
    }).expect(201),
  );
}

/** Deletes the user row but keeps its cached profile (simulates a race). */
export async function deleteUserRowKeepCache(
  t: TestApp,
  userId: string,
): Promise<void> {
  await t.dataSource.getRepository(User).delete({ id: userId });
}

/** Secret fields that must never reach other users. */
export const SECRET_USER_FIELDS = [
  'passwordHash',
  'resetPasswordToken',
  'resetPasswordExpiresAt',
  'rememberedDevices',
  'loggedInDevices',
];
