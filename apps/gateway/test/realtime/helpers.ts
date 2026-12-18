import {
  type Conversation,
  Friendship,
  GroupMember,
  Message,
  ReadReceipt,
} from '@chat-app/database';
import type { Job } from 'bullmq';
import { io, type Socket } from 'socket.io-client';

import { RealtimeGateway } from '../../src/app/realtime/gateways/realtime.gateway';
import { api, data, liveCookies } from '../utils/http';
import { closeAllSockets, sleep, waitForEvent } from '../utils/socket';
import { QueueNames, type TestApp } from '../utils/test-app';
import { befriend, createUser, type TestUser } from '../utils/users';

export interface ConnectionSyncs {
  fullSync: { users: any[] };
  presenceSync: { onlineUserIds: string[] };
  voiceSync: { voiceStates: any[] };
}

export type ReadySocket = Socket & { syncs: ConnectionSyncs };

const sockets = new Set<Socket>();

/**
 * Connects to /chat with the user's session cookie and resolves once the
 * server finished handleConnection (the last thing it sends is
 * voice.presence.sync), so the user room is joined and presence is written.
 * Listeners are attached before connecting, so no sync event can be missed.
 */
export function connectReady(
  t: TestApp,
  user: Pick<TestUser, 'cookies'>,
  timeoutMs = 5000,
): Promise<ReadySocket> {
  const socket = io(`${t.baseUrl}/chat`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { cookie: liveCookies(user.cookies).join('; ') },
  }) as ReadySocket;
  sockets.add(socket);
  const syncs: Partial<ConnectionSyncs> = {};
  socket.on('user.presence.full.sync', (p) => (syncs.fullSync = p));
  socket.on('user.presence.sync', (p) => (syncs.presenceSync = p));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for voice.presence.sync')),
      timeoutMs,
    );
    socket.once('voice.presence.sync', (p) => {
      clearTimeout(timer);
      syncs.voiceSync = p;
      socket.syncs = syncs as ConnectionSyncs;
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      sockets.delete(socket);
      socket.close();
      reject(err);
    });
  });
}

/** Starts connecting and returns the socket at once, to attach listeners first. */
export function openSocket(
  t: TestApp,
  user: Pick<TestUser, 'cookies'>,
): Socket {
  const socket = io(`${t.baseUrl}/chat`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { cookie: liveCookies(user.cookies).join('; ') },
  });
  sockets.add(socket);
  return socket;
}

/** Closes sockets from both connectReady and utils/socket. */
export function closeSockets(): void {
  for (const socket of sockets) {
    socket.removeAllListeners();
    socket.close();
  }
  sockets.clear();
  closeAllSockets();
}

/**
 * For afterAll: closes every socket and lets the server finish its
 * disconnect handlers (they write to Redis) before the app shuts down.
 */
export async function shutdown(t: TestApp): Promise<void> {
  closeSockets();
  const server = t.app.get(RealtimeGateway).server;
  await waitUntil(async () => (await server.fetchSockets()).length === 0);
  await sleep(300);
  await t.close();
}

/** Closes one socket and waits until the server ran handleDisconnect's sync part. */
export async function disconnectAndSettle(
  t: TestApp,
  socket: Socket,
  userId: string,
): Promise<void> {
  socket.close();
  sockets.delete(socket);
  await waitUntil(async () => {
    const raw = await t.redis.getClient().hget('presence:status', userId);
    return !!raw && JSON.parse(raw).autoStatus === 'away';
  });
}

/** Polls `check` until it returns a truthy value (which is returned). */
export async function waitUntil<T>(
  check: () => Promise<T> | T,
  timeoutMs = 4000,
  intervalMs = 40,
): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    last = await check();
    if (last) {
      return last as NonNullable<T>;
    }
    await sleep(intervalMs);
  }
  throw new Error(
    `waitUntil timed out (last value: ${JSON.stringify(last ?? null)})`,
  );
}

/**
 * The WsException-less errors thrown by gateway handlers reach the client as
 * Nest's generic `exception` event, tagged with the event that failed.
 */
export const waitForException = (
  socket: Socket,
  pattern: string,
  timeoutMs = 4000,
) =>
  waitForEvent<{ status: string; message: string; cause: any }>(
    socket,
    'exception',
    (e) => e?.cause?.pattern === pattern,
    timeoutMs,
  );

export const gatewayOf = (t: TestApp) => t.app.get(RealtimeGateway);

/** Drops the realtime rate-limit counters of a user. */
export async function resetRateLimit(t: TestApp, userId: string) {
  const client = t.redis.getClient();
  const keys = await client.keys(`ratelimit:ws:${userId}:*`);
  if (keys.length) {
    await client.del(...keys);
  }
}

/** Friends `a` and `b` and opens their DM through the REST API. */
export async function createDm(
  t: TestApp,
  a: TestUser,
  b: TestUser,
): Promise<Conversation> {
  await befriend(t, a, b);
  return data(
    await api(t, 'post', '/chat/conversations', a, {
      userIds: [a.id, b.id],
    }).expect(201),
  );
}

/** Creates a group owned by `owner` with `members`, plus one channel. */
export async function createGroupWithChannel(
  t: TestApp,
  owner: TestUser,
  members: TestUser[] = [],
  channel: Record<string, unknown> = {},
) {
  const group = data(
    await api(t, 'post', '/groups', owner, {
      name: `Realtime ${Date.now().toString(36)}`,
      memberUserIds: members.map((m) => m.id),
    }).expect(201),
  );
  const created = data(
    await api(t, 'post', `/groups/${group.id}/channels`, owner, {
      name: `chan-${Math.random().toString(36).slice(2, 8)}`,
      ...channel,
    }).expect(201),
  );
  return { group, channel: created as Conversation };
}

/** Adds another channel to an existing group. */
export async function addChannel(
  t: TestApp,
  owner: TestUser,
  groupId: string,
  channel: Record<string, unknown> = {},
): Promise<Conversation> {
  return data(
    await api(t, 'post', `/groups/${groupId}/channels`, owner, {
      name: `chan-${Math.random().toString(36).slice(2, 8)}`,
      ...channel,
    }).expect(201),
  );
}

/** Writes columns of a group membership row. */
export const updateMemberRow = (
  t: TestApp,
  groupId: string,
  userId: string,
  changes: Partial<GroupMember>,
) =>
  t.dataSource
    .getRepository(GroupMember)
    .update({ groupId, userId }, changes as never);

/** Grants direct permissions to a group member. */
export const grant = (
  t: TestApp,
  groupId: string,
  userId: string,
  permissions: string[],
) => updateMemberRow(t, groupId, userId, { permissions });

/** Removes the friendship between two users (DB). */
export async function unfriend(t: TestApp, a: TestUser, b: TestUser) {
  await t.dataSource.getRepository(Friendship).delete({
    requesterId: a.id,
    addresseeId: b.id,
  });
  await t.dataSource.getRepository(Friendship).delete({
    requesterId: b.id,
    addresseeId: a.id,
  });
}

export const messageRow = (t: TestApp, id: string) =>
  t.dataSource.getRepository(Message).findOne({ where: { id } });

export const receiptsOf = (t: TestApp, messageId: string) =>
  t.dataSource.getRepository(ReadReceipt).find({ where: { messageId } });

/** Inserts a message straight into the database. */
export const insertMessage = (
  t: TestApp,
  values: Partial<Message> & { conversationId: string; senderId: string },
) =>
  t.dataSource
    .getRepository(Message)
    .save(
      t.dataSource
        .getRepository(Message)
        .create({ content: 'seeded', ...values } as Message),
    );

/** `send-push` jobs on the notifications queue matching `predicate`. */
export async function pushJobs(
  t: TestApp,
  predicate: (job: Job) => boolean,
): Promise<Job[]> {
  const jobs = await t.jobs(QueueNames.NOTIFICATIONS, 'send-push');
  return jobs.filter(predicate);
}

/** Waits for the `send-push` job matching `predicate`. */
export const waitForPush = (
  t: TestApp,
  predicate: (job: Job) => boolean,
  timeoutMs = 4000,
) => waitUntil(async () => (await pushJobs(t, predicate))[0], timeoutMs);

/** Asserts that no matching push is queued within `windowMs`. */
export async function expectNoPush(
  t: TestApp,
  predicate: (job: Job) => boolean,
  windowMs = 400,
) {
  await sleep(windowMs);
  expect(await pushJobs(t, predicate)).toHaveLength(0);
}

/** Device list shape stored in users.logged_in_devices. */
export const devicesJson = (
  ...devices: { deviceId: string; notificationsEnabled?: boolean }[]
) =>
  JSON.stringify(
    devices.map((d) => ({
      deviceName: 'e2e',
      lastActive: new Date().toISOString(),
      ...d,
    })),
  );

export const presenceOf = async (t: TestApp, userId: string) => {
  const raw = await t.redis.getClient().hget('presence:status', userId);
  return raw ? JSON.parse(raw) : null;
};

export const voiceStateOf = async (t: TestApp, userId: string) => {
  const raw = await t.redis.getClient().hget('voice_states', userId);
  return raw ? JSON.parse(raw) : null;
};

export const activeCallOf = async (t: TestApp, userId: string) => {
  const raw = await t.redis.getClient().hget('active_dm_calls', userId);
  return raw ? JSON.parse(raw) : null;
};

export { createUser, sleep };
