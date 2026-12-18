import type { Job, Queue } from 'bullmq';
import { randomUUID } from 'crypto';

import { GroupsService } from '../../src/app/groups/services/groups.service';
import { UsersService } from '../../src/app/users/services/users.service';
import {
  expectNoEvent,
  waitForEvent,
  type ClientSocket,
} from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, updateUserRow, type TestUser } from '../utils/users';

import {
  closeSockets,
  connectReady,
  createGroupWithChannel,
  devicesJson,
  disconnectAndSettle,
  expectNoPush,
  gatewayOf,
  grant,
  shutdown,
  updateMemberRow,
  voiceStateOf,
  waitForException,
  waitForPush,
  waitUntil,
} from './helpers';

describe('Realtime voice (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterEach(() => {
    closeSockets();
    jest.restoreAllMocks();
  });

  afterAll(() => shutdown(t));

  const voiceChannel = (
    owner: TestUser,
    members: TestUser[] = [],
    extra = {},
  ) => createGroupWithChannel(t, owner, members, { layout: 'voice', ...extra });

  const stateOf = (socket: ClientSocket, userId: string) =>
    waitForEvent(socket, 'voice.state.changed', (p) => p.userId === userId);

  /** voice.join, resolved when the joiner sees its own state change. */
  const joinVoice = async (
    socket: ClientSocket,
    userId: string,
    groupId: string,
    channelId: string,
  ) => {
    const own = stateOf(socket, userId);
    socket.emit('voice.join', { groupId, channelId });
    return own;
  };

  const seedVoice = (userId: string, state: Record<string, unknown> | string) =>
    t.redis
      .getClient()
      .hset(
        'voice_states',
        userId,
        typeof state === 'string' ? state : JSON.stringify(state),
      );

  const pushOfType = (type: string, channelId: string) => (job: Job) =>
    job.data.metadata?.type === type &&
    job.data.metadata?.conversationId === channelId;

  describe('voice.join', () => {
    it('broadcasts the join and invites members who want every notification', async () => {
      const owner = await createUser(t);
      const everything = await createUser(t);
      const memberMention = await createUser(t);
      const accountMention = await createUser(t);
      const groupsOff = await createUser(t);
      const hidden = await createUser(t);
      const { group, channel } = await voiceChannel(
        owner,
        [everything, memberMention, accountMention, groupsOff, hidden],
        { hiddenFromUserIds: [hidden.id] },
      );
      await updateMemberRow(t, group.id, memberMention.id, {
        notificationPref: 'mention',
      });
      await updateUserRow(t, accountMention.id, {
        groupNotificationPref: 'mention',
      });
      await updateUserRow(t, groupsOff.id, {
        notificationsGroupEnabled: false,
      });
      const observer = await connectReady(t, everything);
      const socket = await connectReady(t, owner);

      const seen = stateOf(observer, owner.id);
      const own = await joinVoice(socket, owner.id, group.id, channel.id);

      const expected = {
        userId: owner.id,
        groupId: group.id,
        channelId: channel.id,
        isMuted: false,
        isDeafened: false,
      };
      expect(own).toEqual(expected);
      expect(await seen).toEqual(expected);
      expect(await voiceStateOf(t, owner.id)).toEqual({
        groupId: group.id,
        channelId: channel.id,
        isMuted: false,
        isDeafened: false,
      });
      const job = await waitForPush(t, pushOfType('voice_active', channel.id));
      expect(job.data).toEqual({
        title: '🎙 Voice Channel Active',
        body: `${owner.displayName} joined #${channel.name} in ${group.name}. Join them!`,
        recipients: [`${everything.id}:${everything.deviceId}`],
        metadata: {
          conversationId: channel.id,
          groupId: group.id,
          groupName: group.name,
          channelName: channel.name,
          type: 'voice_active',
        },
      });
    });

    it('does not invite anyone when the channel is already active', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const c = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b, c]);
      const corruptId = randomUUID();
      await seedVoice(b.id, { groupId: group.id, channelId: channel.id });
      await seedVoice(corruptId, '{oops');
      const socket = await connectReady(t, owner);

      try {
        await joinVoice(socket, owner.id, group.id, channel.id);
        await expectNoPush(t, pushOfType('voice_active', channel.id));
      } finally {
        await t.redis.getClient().hdel('voice_states', b.id, corruptId);
      }
    });

    it('ignores other channels and corrupt states when deciding the channel is empty', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const corruptId = randomUUID();
      await seedVoice(corruptId, '{oops');
      await seedVoice(b.id, { groupId: group.id, channelId: randomUUID() });
      const socket = await connectReady(t, owner);

      try {
        await joinVoice(socket, owner.id, group.id, channel.id);
        await waitForPush(t, pushOfType('voice_active', channel.id));
      } finally {
        await t.redis.getClient().hdel('voice_states', b.id, corruptId);
      }
    });

    it('notifies each enabled device, or the account when devices are unknown', async () => {
      const owner = await createUser(t);
      const multi = await createUser(t);
      const none = await createUser(t);
      const broken = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [
        multi,
        none,
        broken,
      ]);
      await updateUserRow(t, multi.id, {
        loggedInDevices: devicesJson(
          { deviceId: 'on' },
          { deviceId: 'off', notificationsEnabled: false },
        ),
      });
      await updateUserRow(t, none.id, { loggedInDevices: null as never });
      await updateUserRow(t, broken.id, { loggedInDevices: '{nope' });
      const socket = await connectReady(t, owner);

      await joinVoice(socket, owner.id, group.id, channel.id);

      const job = await waitForPush(t, pushOfType('voice_active', channel.id));
      expect(job.data.recipients.sort()).toEqual(
        [`${multi.id}:on`, none.id, broken.id].sort(),
      );
    });

    it('keeps a ghost admin invisible and silent', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await voiceChannel(owner, [ghost]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const observer = await connectReady(t, owner);
      const socket = await connectReady(t, ghost);

      const hidden = expectNoEvent(
        observer,
        'voice.state.changed',
        (p) => p.userId === ghost.id,
      );
      await joinVoice(socket, ghost.id, group.id, channel.id);

      await hidden;
      expect(await voiceStateOf(t, ghost.id)).toMatchObject({
        channelId: channel.id,
      });
      await expectNoPush(t, pushOfType('voice_active', channel.id));
      await t.redis.getClient().hdel('voice_states', ghost.id);
    });

    it('skips the invitation for an unknown channel', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group } = await voiceChannel(owner, [b]);
      const socket = await connectReady(t, owner);
      const channelId = randomUUID();

      await joinVoice(socket, owner.id, group.id, channelId);

      await expectNoPush(t, pushOfType('voice_active', channelId));
      await t.redis.getClient().hdel('voice_states', owner.id);
    });

    it('names the joiner after their email when their profile cannot be loaded', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const socket = await connectReady(t, owner);
      const users = t.app.get(UsersService);
      const real = users.findById.bind(users);
      jest
        .spyOn(users, 'findById')
        .mockImplementation(async (id: string, bypass?: boolean) => {
          if (id === owner.id) {
            throw new Error('profile lookup failed');
          }
          return real(id, bypass);
        });

      await joinVoice(socket, owner.id, group.id, channel.id);

      const job = await waitForPush(t, pushOfType('voice_active', channel.id));
      expect(job.data.body).toBe(
        `${owner.email.split('@')[0]} joined #${channel.name} in ${group.name}. Join them!`,
      );
    });

    it('skips members whose profile cannot be loaded', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const socket = await connectReady(t, owner);
      const users = t.app.get(UsersService);
      const real = users.findById.bind(users);
      jest
        .spyOn(users, 'findById')
        .mockImplementation(async (id: string, bypass?: boolean) => {
          if (id === b.id) {
            throw new Error('profile lookup failed');
          }
          return real(id, bypass);
        });

      await joinVoice(socket, owner.id, group.id, channel.id);

      await expectNoPush(t, pushOfType('voice_active', channel.id));
    });

    it('still joins when the invitation cannot be prepared or queued', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const socket = await connectReady(t, owner);
      jest
        .spyOn(t.app.get(GroupsService), 'getGroup')
        .mockRejectedValueOnce(new Error('db down'));

      await joinVoice(socket, owner.id, group.id, channel.id);
      await expectNoPush(t, pushOfType('voice_active', channel.id));

      const queue = (gatewayOf(t) as any).notificationsQueue as Queue;
      const add = jest
        .spyOn(queue, 'add')
        .mockRejectedValueOnce(new Error('redis down'));
      await t.redis.getClient().hdel('voice_states', owner.id);
      await joinVoice(socket, owner.id, group.id, channel.id);
      await waitUntil(() => add.mock.calls.length > 0);
      expect(await voiceStateOf(t, owner.id)).toMatchObject({
        channelId: channel.id,
      });
    });
  });

  describe('voice.ping.nonjoined', () => {
    it('pings members who are not in the channel and want group notifications', async () => {
      const owner = await createUser(t);
      const joined = await createUser(t);
      const idle = await createUser(t);
      const mentionOnly = await createUser(t);
      const accountNone = await createUser(t);
      const memberNone = await createUser(t);
      const groupsOff = await createUser(t);
      const hidden = await createUser(t);
      const { group, channel } = await voiceChannel(
        owner,
        [joined, idle, mentionOnly, accountNone, memberNone, groupsOff, hidden],
        { hiddenFromUserIds: [hidden.id] },
      );
      await updateMemberRow(t, group.id, mentionOnly.id, {
        notificationPref: 'mention',
      });
      await updateUserRow(t, accountNone.id, { groupNotificationPref: 'none' });
      await updateMemberRow(t, group.id, memberNone.id, {
        notificationPref: 'none',
      });
      await updateUserRow(t, groupsOff.id, {
        notificationsGroupEnabled: false,
      });
      await updateUserRow(t, idle.id, {
        loggedInDevices: devicesJson({ deviceId: 'idle-phone' }),
      });
      await updateUserRow(t, mentionOnly.id, { loggedInDevices: '{bad' });
      const corruptId = randomUUID();
      await seedVoice(joined.id, { groupId: group.id, channelId: channel.id });
      await seedVoice(corruptId, '{oops');
      const socket = await connectReady(t, owner);

      try {
        socket.emit('voice.ping.nonjoined', {
          groupId: group.id,
          channelId: channel.id,
        });

        const job = await waitForPush(t, pushOfType('voice_ping', channel.id));
        expect(job.data).toEqual({
          title: '🎙 Voice Channel Ping',
          body: `${owner.displayName} is pinging you to join #${channel.name} in ${group.name}`,
          recipients: expect.any(Array),
          metadata: {
            conversationId: channel.id,
            groupId: group.id,
            groupName: group.name,
            channelName: channel.name,
            type: 'voice_ping',
          },
        });
        expect(job.data.recipients.sort()).toEqual(
          [`${idle.id}:idle-phone`, mentionOnly.id].sort(),
        );
      } finally {
        await t.redis.getClient().hdel('voice_states', joined.id, corruptId);
      }
    });

    it('does nothing for an unknown channel or group', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const socket = await connectReady(t, owner);
      const noError = expectNoEvent(socket, 'exception');

      socket.emit('voice.ping.nonjoined', {
        groupId: group.id,
        channelId: randomUUID(),
      });
      socket.emit('voice.ping.nonjoined', {
        groupId: randomUUID(),
        channelId: channel.id,
      });

      await noError;
      await expectNoPush(t, pushOfType('voice_ping', channel.id));
    });

    it('queues nothing when there is nobody to ping', async () => {
      const owner = await createUser(t);
      const { group, channel } = await voiceChannel(owner);
      const socket = await connectReady(t, owner);

      socket.emit('voice.ping.nonjoined', {
        groupId: group.id,
        channelId: channel.id,
      });

      await expectNoPush(t, pushOfType('voice_ping', channel.id));
    });

    it('falls back to the email name and skips unreadable members', async () => {
      const owner = await createUser(t);
      const broken = await createUser(t);
      const fine = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [broken, fine]);
      const socket = await connectReady(t, owner);
      const users = t.app.get(UsersService);
      const real = users.findById.bind(users);
      jest
        .spyOn(users, 'findById')
        .mockImplementation(async (id: string, bypass?: boolean) => {
          if (id === owner.id || id === broken.id) {
            throw new Error('profile lookup failed');
          }
          return real(id, bypass);
        });

      socket.emit('voice.ping.nonjoined', {
        groupId: group.id,
        channelId: channel.id,
      });

      const job = await waitForPush(t, pushOfType('voice_ping', channel.id));
      expect(job.data.body).toMatch(
        new RegExp(`^${owner.email.split('@')[0]} is pinging you`),
      );
      expect(job.data.recipients).toEqual([`${fine.id}:${fine.deviceId}`]);
    });
  });

  describe('voice.leave', () => {
    it('clears the state and tells everyone', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const observer = await connectReady(t, b);
      const socket = await connectReady(t, owner);
      await seedVoice(owner.id, { groupId: group.id, channelId: channel.id });

      const left = stateOf(observer, owner.id);
      socket.emit('voice.leave');

      expect(await left).toEqual({
        userId: owner.id,
        groupId: group.id,
        channelId: null,
        isMuted: false,
        isDeafened: false,
      });
      expect(await voiceStateOf(t, owner.id)).toBeNull();
    });

    it('only tells a ghost admin about their own leave', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await voiceChannel(owner, [ghost]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const observer = await connectReady(t, owner);
      const socket = await connectReady(t, ghost);
      await seedVoice(ghost.id, { groupId: group.id, channelId: channel.id });

      const hidden = expectNoEvent(
        observer,
        'voice.state.changed',
        (p) => p.userId === ghost.id,
      );
      const own = stateOf(socket, ghost.id);
      socket.emit('voice.leave');

      expect((await own).channelId).toBeNull();
      await hidden;
    });

    it('does nothing when the user is not in voice or the state is corrupt', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);

      const quiet = expectNoEvent(
        socket,
        'voice.state.changed',
        (p) => p.userId === user.id,
      );
      socket.emit('voice.leave');
      await quiet;

      await seedVoice(user.id, '{oops');
      const stillQuiet = expectNoEvent(
        socket,
        'voice.state.changed',
        (p) => p.userId === user.id,
      );
      socket.emit('voice.leave');
      await stillQuiet;
      await t.redis.getClient().hdel('voice_states', user.id);
    });
  });

  describe('voice.state.update', () => {
    it('stores mute/deafen and tells everyone', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const observer = await connectReady(t, b);
      const socket = await connectReady(t, owner);
      await seedVoice(owner.id, {
        groupId: group.id,
        channelId: channel.id,
        isMuted: false,
        isDeafened: false,
      });

      const changed = stateOf(observer, owner.id);
      socket.emit('voice.state.update', { isMuted: true, isDeafened: true });

      expect(await changed).toEqual({
        userId: owner.id,
        groupId: group.id,
        channelId: channel.id,
        isMuted: true,
        isDeafened: true,
      });
      expect(await voiceStateOf(t, owner.id)).toMatchObject({
        isMuted: true,
        isDeafened: true,
      });
      await t.redis.getClient().hdel('voice_states', owner.id);
    });

    it('only tells a ghost admin about their own change', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await voiceChannel(owner, [ghost]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const observer = await connectReady(t, owner);
      const socket = await connectReady(t, ghost);
      await seedVoice(ghost.id, { groupId: group.id, channelId: channel.id });

      const hidden = expectNoEvent(
        observer,
        'voice.state.changed',
        (p) => p.userId === ghost.id,
      );
      const own = stateOf(socket, ghost.id);
      socket.emit('voice.state.update', { isMuted: true, isDeafened: false });

      expect((await own).isMuted).toBe(true);
      await hidden;
      await t.redis.getClient().hdel('voice_states', ghost.id);
    });

    it('ignores updates outside voice or with a corrupt state', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);

      const quiet = expectNoEvent(
        socket,
        'voice.state.changed',
        (p) => p.userId === user.id,
      );
      socket.emit('voice.state.update', { isMuted: true, isDeafened: false });
      await quiet;
      expect(await voiceStateOf(t, user.id)).toBeNull();

      await seedVoice(user.id, '{oops');
      const stillQuiet = expectNoEvent(
        socket,
        'voice.state.changed',
        (p) => p.userId === user.id,
      );
      socket.emit('voice.state.update', { isMuted: true, isDeafened: false });
      await stillQuiet;
      await t.redis.getClient().hdel('voice_states', user.id);
    });
  });

  describe('voice.disconnect.user', () => {
    const disconnectAttempt = async (
      socket: ClientSocket,
      groupId: string,
      targetUserId: string,
    ) => {
      const error = waitForException(socket, 'voice.disconnect.user');
      socket.emit('voice.disconnect.user', { groupId, targetUserId });
      return error;
    };

    it('lets the owner kick a member out of voice', async () => {
      const owner = await createUser(t);
      const target = await createUser(t);
      const watcher = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [target, watcher]);
      const ownerSocket = await connectReady(t, owner);
      const targetSocket = await connectReady(t, target);
      const watcherSocket = await connectReady(t, watcher);
      await seedVoice(target.id, { groupId: group.id, channelId: channel.id });

      const forced = waitForEvent(targetSocket, 'voice.force.disconnect');
      const seen = stateOf(watcherSocket, target.id);
      ownerSocket.emit('voice.disconnect.user', {
        groupId: group.id,
        targetUserId: target.id,
      });

      expect(await forced).toEqual({
        groupId: group.id,
        channelId: channel.id,
      });
      expect((await seen).channelId).toBeNull();
      expect(await voiceStateOf(t, target.id)).toBeNull();
    });

    it('lets a member with manage_roles kick a plain member', async () => {
      const owner = await createUser(t);
      const moderator = await createUser(t);
      const target = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [moderator, target]);
      await grant(t, group.id, moderator.id, ['manage_roles']);
      const modSocket = await connectReady(t, moderator);
      const targetSocket = await connectReady(t, target);
      await seedVoice(target.id, { groupId: group.id, channelId: channel.id });

      const forced = waitForEvent(targetSocket, 'voice.force.disconnect');
      modSocket.emit('voice.disconnect.user', {
        groupId: group.id,
        targetUserId: target.id,
      });

      await forced;
      expect(await voiceStateOf(t, target.id)).toBeNull();
    });

    it('refuses to kick a member of equal rank', async () => {
      const owner = await createUser(t);
      const admin = await createUser(t);
      const otherAdmin = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [admin, otherAdmin]);
      await updateMemberRow(t, group.id, admin.id, { role: 'admin' as never });
      await updateMemberRow(t, group.id, otherAdmin.id, {
        role: 'admin' as never,
      });
      await seedVoice(otherAdmin.id, {
        groupId: group.id,
        channelId: channel.id,
      });
      const socket = await connectReady(t, admin);

      try {
        await disconnectAttempt(socket, group.id, otherAdmin.id);
        expect(await voiceStateOf(t, otherAdmin.id)).not.toBeNull();
      } finally {
        await t.redis.getClient().hdel('voice_states', otherAdmin.id);
      }
    });

    it('refuses members without moderation rights', async () => {
      const owner = await createUser(t);
      const member = await createUser(t);
      const { group } = await voiceChannel(owner, [member]);
      const socket = await connectReady(t, member);

      await disconnectAttempt(socket, group.id, owner.id);
    });

    it('refuses to target yourself, unknown groups and non-members', async () => {
      const owner = await createUser(t);
      const outsider = await createUser(t);
      const { group } = await voiceChannel(owner);
      const ownerSocket = await connectReady(t, owner);
      const outsiderSocket = await connectReady(t, outsider);

      await disconnectAttempt(ownerSocket, group.id, owner.id);
      await disconnectAttempt(ownerSocket, randomUUID(), outsider.id);
      await disconnectAttempt(outsiderSocket, group.id, owner.id);
      await disconnectAttempt(ownerSocket, group.id, outsider.id);
    });

    it('does nothing when the target is not in voice or its state is corrupt', async () => {
      const owner = await createUser(t);
      const target = await createUser(t);
      const { group } = await voiceChannel(owner, [target]);
      const ownerSocket = await connectReady(t, owner);
      const targetSocket = await connectReady(t, target);

      const notForced = expectNoEvent(targetSocket, 'voice.force.disconnect');
      const noError = expectNoEvent(ownerSocket, 'exception');
      ownerSocket.emit('voice.disconnect.user', {
        groupId: group.id,
        targetUserId: target.id,
      });
      await Promise.all([notForced, noError]);

      await seedVoice(target.id, '{oops');
      const stillNotForced = expectNoEvent(
        targetSocket,
        'voice.force.disconnect',
      );
      ownerSocket.emit('voice.disconnect.user', {
        groupId: group.id,
        targetUserId: target.id,
      });
      await stillNotForced;
      await t.redis.getClient().hdel('voice_states', target.id);
    });
  });

  describe('voice.signal', () => {
    it('relays WebRTC signals to the target user', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const aSocket = await connectReady(t, a);
      const bSocket = await connectReady(t, b);

      const signal = waitForEvent(bSocket, 'voice.signal');
      aSocket.emit('voice.signal', {
        targetUserId: b.id,
        signal: { type: 'offer', sdp: 'v=0' },
      });

      expect(await signal).toEqual({
        senderUserId: a.id,
        signal: { type: 'offer', sdp: 'v=0' },
      });
    });
  });

  describe('disconnect cleanup', () => {
    it('removes the voice state of a user who drops and tells everyone', async () => {
      const owner = await createUser(t);
      const b = await createUser(t);
      const { group, channel } = await voiceChannel(owner, [b]);
      const observer = await connectReady(t, b);
      const socket = await connectReady(t, owner);
      await seedVoice(owner.id, { groupId: group.id, channelId: channel.id });

      const left = waitForEvent(
        observer,
        'voice.state.changed',
        (p) => p.userId === owner.id && p.channelId === null,
      );
      socket.close();

      expect((await left).groupId).toBe(group.id);
      expect(await voiceStateOf(t, owner.id)).toBeNull();
    });

    it('keeps a ghost admin’s drop private', async () => {
      const owner = await createUser(t);
      const ghost = await createUser(t, { role: 'admin' });
      const { group, channel } = await voiceChannel(owner, [ghost]);
      await updateMemberRow(t, group.id, ghost.id, { isGhost: true });
      const observer = await connectReady(t, owner);
      const socket = await connectReady(t, ghost);
      await seedVoice(ghost.id, { groupId: group.id, channelId: channel.id });

      const hidden = expectNoEvent(
        observer,
        'voice.state.changed',
        (p) => p.userId === ghost.id,
      );
      await disconnectAndSettle(t, socket, ghost.id);

      await hidden;
      expect(await voiceStateOf(t, ghost.id)).toBeNull();
    });

    it('still updates presence when the voice state is corrupt', async () => {
      const user = await createUser(t);
      const socket = await connectReady(t, user);
      await seedVoice(user.id, '{oops');

      await disconnectAndSettle(t, socket, user.id);

      expect(await t.redis.getClient().hget('voice_states', user.id)).toBe(
        '{oops',
      );
      await t.redis.getClient().hdel('voice_states', user.id);
    });
  });
});
