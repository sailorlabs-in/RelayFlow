import type { Job } from 'bullmq';
import { randomUUID } from 'crypto';

import { UsersService } from '../../src/app/users/services/users.service';
import { expectNoEvent, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, updateUserRow } from '../utils/users';

import {
  activeCallOf,
  closeSockets,
  connectReady,
  createDm,
  devicesJson,
  disconnectAndSettle,
  expectNoPush,
  shutdown,
  waitForPush,
  waitUntil,
} from './helpers';

describe('Realtime DM calls (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  const callPush = (callerId: string, conversationId: string) => (job: Job) =>
    job.data.metadata?.type === 'dm_call' &&
    job.data.metadata?.callerId === callerId &&
    job.data.metadata?.conversationId === conversationId;

  const callSetup = async () => {
    const caller = await createUser(t);
    const callee = await createUser(t);
    const dm = await createDm(t, caller, callee);
    const callerSocket = await connectReady(t, caller);
    const calleeSocket = await connectReady(t, callee);
    return { caller, callee, dm, callerSocket, calleeSocket };
  };

  describe('dm.call.start', () => {
    it('rings the callee, records the call and pushes to their devices', async () => {
      const { caller, callee, dm, callerSocket, calleeSocket } =
        await callSetup();

      const incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });

      expect(await incoming).toEqual({
        callerId: caller.id,
        callerName: caller.displayName,
        conversationId: dm.id,
      });
      expect(await activeCallOf(t, caller.id)).toEqual({
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      expect(await activeCallOf(t, callee.id)).toEqual({
        callerId: caller.id,
        conversationId: dm.id,
      });
      const job = await waitForPush(t, callPush(caller.id, dm.id));
      expect(job.data).toEqual({
        title: '📞 Incoming Call',
        body: `${caller.displayName} is calling you.`,
        recipients: [`${callee.id}:${callee.deviceId}`],
        metadata: {
          type: 'dm_call',
          callerId: caller.id,
          conversationId: dm.id,
        },
      });
    });

    it('falls back to the username, then the email, for the caller name', async () => {
      const { caller, callee, dm, callerSocket, calleeSocket } =
        await callSetup();
      await updateUserRow(t, caller.id, { displayName: null as never });

      let incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      expect((await incoming).callerName).toBe(caller.username);

      await updateUserRow(t, caller.id, { username: null as never });
      incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      expect((await incoming).callerName).toBe(caller.email.split('@')[0]);
    });

    it('pushes to the account when devices are unknown, and to nobody when all are muted', async () => {
      const { caller, callee, dm, callerSocket: socket } = await callSetup();

      await updateUserRow(t, callee.id, { loggedInDevices: '{broken' });
      socket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      const job = await waitForPush(t, callPush(caller.id, dm.id));
      expect(job.data.recipients).toEqual([callee.id]);
      await job.remove();

      await updateUserRow(t, callee.id, {
        loggedInDevices: devicesJson({
          deviceId: 'muted',
          notificationsEnabled: false,
        }),
      });
      socket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      await waitUntil(async () => (await activeCallOf(t, callee.id)) !== null);
      await expectNoPush(t, callPush(caller.id, dm.id));
    });

    it('still rings when the callee profile cannot be loaded', async () => {
      const { caller, callee, dm, callerSocket, calleeSocket } =
        await callSetup();
      const users = t.app.get(UsersService);
      const real = users.findById.bind(users);
      jest
        .spyOn(users, 'findById')
        .mockImplementation(async (id: string, bypass?: boolean) => {
          if (id === callee.id) {
            throw new Error('profile lookup failed');
          }
          return real(id, bypass);
        });

      const incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });

      await incoming;
      await expectNoPush(t, callPush(caller.id, dm.id));
    });
  });

  describe('answering and ending', () => {
    it('tells the caller the call was accepted', async () => {
      const { caller, callee, dm, callerSocket, calleeSocket } =
        await callSetup();

      const accepted = waitForEvent(callerSocket, 'dm.call.accepted');
      calleeSocket.emit('dm.call.accept', {
        targetUserId: caller.id,
        conversationId: dm.id,
      });

      expect(await accepted).toEqual({
        accepterId: callee.id,
        conversationId: dm.id,
      });
    });

    it('tells the caller the call was rejected and clears it', async () => {
      const { caller, callee, dm, callerSocket, calleeSocket } =
        await callSetup();
      const incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      await incoming;

      const rejected = waitForEvent(callerSocket, 'dm.call.rejected');
      calleeSocket.emit('dm.call.reject', {
        targetUserId: caller.id,
        conversationId: dm.id,
      });

      expect(await rejected).toEqual({
        rejecterId: callee.id,
        conversationId: dm.id,
      });
      expect(await activeCallOf(t, caller.id)).toBeNull();
      expect(await activeCallOf(t, callee.id)).toBeNull();
    });

    it('tells the other side about a hang-up and clears the call', async () => {
      const { caller, callee, dm, callerSocket, calleeSocket } =
        await callSetup();
      const incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      await incoming;

      const hungUp = waitForEvent(calleeSocket, 'dm.call.hungup');
      callerSocket.emit('dm.call.hangup', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });

      expect(await hungUp).toEqual({
        hangerId: caller.id,
        conversationId: dm.id,
      });
      expect(await activeCallOf(t, caller.id)).toBeNull();
      expect(await activeCallOf(t, callee.id)).toBeNull();
    });
  });

  describe('dropping out of a call', () => {
    it('tells the other side when a participant disconnects', async () => {
      const { caller, callee, dm, callerSocket, calleeSocket } =
        await callSetup();
      const incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      await incoming;

      const dropped = waitForEvent(calleeSocket, 'dm.call.disconnected');
      callerSocket.close();

      expect(await dropped).toEqual({
        userId: caller.id,
        userName: caller.displayName,
        conversationId: dm.id,
      });
      await waitUntil(async () => (await activeCallOf(t, caller.id)) === null);
      expect(await activeCallOf(t, callee.id)).toBeNull();
    });

    it('names a dropped callee by email when they have no other name', async () => {
      const { callee, dm, callerSocket, calleeSocket } = await callSetup();
      await updateUserRow(t, callee.id, {
        displayName: null as never,
        username: null as never,
      });
      const incoming = waitForEvent(calleeSocket, 'dm.call.incoming');
      callerSocket.emit('dm.call.start', {
        targetUserId: callee.id,
        conversationId: dm.id,
      });
      await incoming;

      const dropped = waitForEvent(callerSocket, 'dm.call.disconnected');
      calleeSocket.close();

      expect((await dropped).userName).toBe(callee.email.split('@')[0]);
    });

    it('clears a dangling call record without a partner', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);
      await t.redis
        .getClient()
        .hset(
          'active_dm_calls',
          user.id,
          JSON.stringify({ conversationId: randomUUID() }),
        );

      await disconnectAndSettle(t, socket, user.id);

      expect(await activeCallOf(t, user.id)).toBeNull();
    });

    it('survives a corrupt call record', async () => {
      const observer = await createUser(t);
      const user = await createUser(t);
      const watching = await connectReady(t, observer);
      const socket = await connectReady(t, user);
      await t.redis.getClient().hset('active_dm_calls', user.id, '{oops');

      const noDrop = expectNoEvent(watching, 'dm.call.disconnected');
      await disconnectAndSettle(t, socket, user.id);

      await noDrop;
      await t.redis.getClient().hdel('active_dm_calls', user.id);
    });
  });
});
