import { Friendship, FriendshipStatus } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import {
  closeAllSockets,
  connectSocket,
  sleep,
  waitForEvent,
} from '../utils/socket';
import { createTestApp, QueueNames, type TestApp } from '../utils/test-app';
import {
  befriend,
  createUser,
  registerUser,
  updateUserRow,
  type TestUser,
} from '../utils/users';
import {
  expectError,
  findFriendship,
  pushJobsFor,
  requestFriend,
  SECRET_USER_FIELDS,
} from './helpers';

const ids = (users: Array<{ id: string }>) => users.map((u) => u.id);

describe('Users: friends (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    closeAllSockets();
    await sleep(500);
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  describe('GET /users/search-friend', () => {
    it('finds verified users by email, username or name, never the caller', async () => {
      const marker = `fs${randomUUID().slice(0, 6)}`;
      const me = await createUser(t, { displayName: `Me ${marker}` });
      const byName = await createUser(t, { displayName: `Found ${marker}` });
      const unverified = await registerUser(t, {
        displayName: `Ghost ${marker}`,
      });

      const res = await api(
        t,
        'get',
        `/users/search-friend?query=${marker.toUpperCase()}`,
        me,
      ).expect(200);

      expect(ids(data(res))).toEqual([byName.id]);
      expect(ids(data(res))).not.toContain(unverified.id);
      // Only the public projection is returned.
      expect(Object.keys(data(res)[0]).sort()).toEqual(
        [
          'avatarThumbnailUrl',
          'avatarUrl',
          'displayName',
          'email',
          'id',
          'status',
          'username',
        ].sort(),
      );

      const byUsername = data(
        await api(
          t,
          'get',
          `/users/search-friend?query=${byName.username}`,
          me,
        ).expect(200),
      );
      expect(ids(byUsername)).toEqual([byName.id]);

      const byEmail = data(
        await api(
          t,
          'get',
          `/users/search-friend?query=${encodeURIComponent(byName.email)}`,
          me,
        ).expect(200),
      );
      expect(ids(byEmail)).toEqual([byName.id]);
    });

    it('a search ignores visibility settings', async () => {
      const me = await createUser(t, { prefix: 'fsvis' });
      const hidden = await createUser(t, { prefix: 'fsvishidden' });
      await api(t, 'patch', '/users/profile', hidden, {
        visibility: 'nobody',
      }).expect(200);

      const res = await api(
        t,
        'get',
        `/users/search-friend?query=${hidden.username}`,
        me,
      ).expect(200);

      expect(ids(data(res))).toEqual([hidden.id]);
    });

    it('without a query suggests only users who allow it', async () => {
      const me = await createUser(t, { prefix: 'fsnone' });
      const open = await createUser(t, { prefix: 'fsnoneopen' });
      const fof = await createUser(t, { prefix: 'fsnonefof' });
      const nobody = await createUser(t, { prefix: 'fsnonenobody' });
      await api(t, 'patch', '/users/profile', fof, {
        visibility: 'friends_of_friends',
      }).expect(200);
      await api(t, 'patch', '/users/profile', nobody, {
        visibility: 'nobody',
      }).expect(200);

      for (const query of ['', '?query=', '?query=undefined', '?query=null']) {
        const res = await api(
          t,
          'get',
          `/users/search-friend${query}`,
          me,
        ).expect(200);
        const found = ids(data(res));
        expect(found).toContain(open.id);
        expect(found).not.toContain(me.id);
        expect(found).not.toContain(fof.id);
        expect(found).not.toContain(nobody.id);
      }
    });

    it('suggests friends-of-friends only to people who share a friend', async () => {
      const me = await createUser(t, { prefix: 'fof' });
      const bridge = await createUser(t, { prefix: 'fofbridge' });
      const fofLinked = await createUser(t, { prefix: 'foflinked' });
      const fofStranger = await createUser(t, { prefix: 'fofstranger' });
      for (const u of [fofLinked, fofStranger]) {
        await api(t, 'patch', '/users/profile', u, {
          visibility: 'friends_of_friends',
        }).expect(200);
      }
      await befriend(t, me, bridge);
      // Linked in the other direction (bridge is the addressee) on purpose.
      await befriend(t, fofLinked, bridge);

      const res = await api(t, 'get', '/users/search-friend', me).expect(200);

      const found = ids(data(res));
      expect(found).toContain(bridge.id);
      expect(found).toContain(fofLinked.id);
      expect(found).not.toContain(fofStranger.id);
    });

    it('requires a session', async () => {
      const res = await api(t, 'get', '/users/search-friend?query=x');

      expectError(res, 401, ErrorCodes.NOT_AUTHENTICATED);
    });
  });

  describe('POST /users/friends/request', () => {
    it('creates a pending request, notifies the addressee and queues a push', async () => {
      const a = await createUser(t, { prefix: 'frq' });
      const b = await createUser(t, { prefix: 'frqb' });
      const bSocket = await connectSocket(t, b);
      const received = waitForEvent(bSocket, 'friend.request.received');

      const friendship = await requestFriend(t, a, b);

      expect(friendship).toMatchObject({
        requesterId: a.id,
        addresseeId: b.id,
        status: FriendshipStatus.PENDING,
        requester: expect.objectContaining({ id: a.id }),
        addressee: expect.objectContaining({ id: b.id }),
      });
      expect(await received).toMatchObject({
        id: friendship.id,
        requesterId: a.id,
      });
      expect((await findFriendship(t, friendship.id))?.status).toBe(
        FriendshipStatus.PENDING,
      );

      const [job] = await pushJobsFor(t, b.id);
      expect(job.data).toEqual({
        title: 'New Friend Request',
        body: `${a.displayName} sent you a friend request!`,
        recipients: [`${b.id}:${b.deviceId}`],
        metadata: {
          type: 'friend_request',
          requestId: friendship.id,
          senderId: a.id,
          senderName: a.displayName,
        },
      });
    });

    it('accepts an email address as well as a username', async () => {
      const a = await createUser(t, { prefix: 'frqmail' });
      const b = await createUser(t, { prefix: 'frqmailb' });

      const res = await api(t, 'post', '/users/friends/request', a, {
        emailOrUsername: b.email,
      }).expect(201);

      expect(data(res).addresseeId).toBe(b.id);
    });

    it('rejects unknown users, self requests and duplicates', async () => {
      const a = await createUser(t, { prefix: 'frqerr' });
      const b = await createUser(t, { prefix: 'frqerrb' });

      expectError(
        await api(t, 'post', '/users/friends/request', a, {
          emailOrUsername: 'nobody-here',
        }),
        404,
        ErrorCodes.USER_NOT_FOUND,
      );
      expectError(
        await api(t, 'post', '/users/friends/request', a, {
          emailOrUsername: a.username,
        }),
        400,
        ErrorCodes.FRIEND_REQUEST_TO_SELF,
      );

      await requestFriend(t, a, b);
      expectError(
        await api(t, 'post', '/users/friends/request', a, {
          emailOrUsername: b.username,
        }),
        409,
        ErrorCodes.FRIEND_REQUEST_ALREADY_SENT,
      );
    });

    it('rejects a request between existing friends', async () => {
      const a = await createUser(t, { prefix: 'frqfr' });
      const b = await createUser(t, { prefix: 'frqfrb' });
      await befriend(t, a, b);

      const res = await api(t, 'post', '/users/friends/request', b, {
        emailOrUsername: a.username,
      });

      expectError(res, 409, ErrorCodes.ALREADY_FRIENDS);
    });

    it('auto-accepts when the other side already asked, and tells both', async () => {
      const a = await createUser(t, { prefix: 'frqauto' });
      const b = await createUser(t, { prefix: 'frqautob' });
      const pending = await requestFriend(t, a, b);
      const aSocket = await connectSocket(t, a);
      const bSocket = await connectSocket(t, b);
      const toA = waitForEvent(aSocket, 'friend.request.accepted');
      const toB = waitForEvent(bSocket, 'friend.request.accepted');
      const jobsBefore = (await pushJobsFor(t, a.id)).length;

      const friendship = await requestFriend(t, b, a);

      expect(friendship).toMatchObject({
        id: pending.id,
        status: FriendshipStatus.ACCEPTED,
        requesterId: a.id,
        addresseeId: b.id,
      });
      expect((await toA).id).toBe(pending.id);
      expect((await toB).id).toBe(pending.id);
      // No "new request" push for an accepted friendship.
      expect(await pushJobsFor(t, a.id)).toHaveLength(jobsBefore);
    });

    it('re-opens a declined friendship as a new pending request', async () => {
      const a = await createUser(t, { prefix: 'frqdec' });
      const b = await createUser(t, { prefix: 'frqdecb' });
      const old = await requestFriend(t, a, b);
      await t.dataSource
        .getRepository(Friendship)
        .update({ id: old.id }, { status: FriendshipStatus.DECLINED });

      const friendship = await requestFriend(t, b, a);

      expect(friendship).toMatchObject({
        id: old.id,
        status: FriendshipStatus.PENDING,
        requesterId: b.id,
        addresseeId: a.id,
      });
    });

    describe('push notification', () => {
      let a: TestUser;
      let b: TestUser;

      beforeEach(async () => {
        a = await createUser(t, { prefix: 'frqpush' });
        b = await createUser(t, { prefix: 'frqpushb' });
      });

      it('is skipped when the addressee turned notifications off', async () => {
        await updateUserRow(t, b.id, { notificationsEnabled: false });

        await requestFriend(t, a, b);

        expect(await pushJobsFor(t, b.id)).toHaveLength(0);
      });

      it('is skipped when friend-request notifications are off', async () => {
        await updateUserRow(t, b.id, {
          notificationsFriendRequestEnabled: false,
        });

        await requestFriend(t, a, b);

        expect(await pushJobsFor(t, b.id)).toHaveLength(0);
      });

      it('is skipped when every device muted notifications', async () => {
        await updateUserRow(t, b.id, {
          loggedInDevices: JSON.stringify([
            { deviceId: 'd1', notificationsEnabled: false },
          ]),
        });

        await requestFriend(t, a, b);

        expect(await pushJobsFor(t, b.id)).toHaveLength(0);
      });

      it('targets only the devices that allow notifications', async () => {
        await updateUserRow(t, b.id, {
          loggedInDevices: JSON.stringify([
            { deviceId: 'muted', notificationsEnabled: false },
            { deviceId: 'phone', notificationsEnabled: true },
            { deviceId: 'legacy' },
          ]),
        });

        await requestFriend(t, a, b);

        const [job] = await pushJobsFor(t, b.id);
        expect(job.data.recipients).toEqual([
          `${b.id}:phone`,
          `${b.id}:legacy`,
        ]);
      });

      it.each([
        ['no devices', '[]'],
        ['an unreadable device list', '{not json'],
        ['no device column', null],
      ])('falls back to the user id with %s', async (_label, devices) => {
        await updateUserRow(t, b.id, { loggedInDevices: devices as never });

        await requestFriend(t, a, b);

        const [job] = await pushJobsFor(t, b.id);
        expect(job.data.recipients).toEqual([b.id]);
      });

      it('names the sender by email when they have no display name', async () => {
        await updateUserRow(t, a.id, { displayName: '' });

        await requestFriend(t, a, b);

        const [job] = await pushJobsFor(t, b.id);
        const local = a.email.split('@')[0];
        expect(job.data.body).toBe(`${local} sent you a friend request!`);
        expect(job.data.metadata.senderName).toBe(local);
      });

      it('does not fail the request when the queue is down', async () => {
        jest
          .spyOn(t.queue(QueueNames.NOTIFICATIONS), 'add')
          .mockRejectedValueOnce(new Error('redis down'));

        const friendship = await requestFriend(t, a, b);

        expect(friendship.status).toBe(FriendshipStatus.PENDING);
        expect(await findFriendship(t, friendship.id)).not.toBeNull();
      });
    });

    // KNOWN BUG: the response (and the friend.request.received event) embed
    // the full requester/addressee User entities, so anyone can read another
    // user's passwordHash and device list just by sending them a request.
    it.failing("does not leak the other user's secrets", async () => {
      const a = await createUser(t, { prefix: 'frqleak' });
      const b = await createUser(t, { prefix: 'frqleakb' });

      const friendship = await requestFriend(t, a, b);

      for (const field of SECRET_USER_FIELDS) {
        expect(friendship.addressee).not.toHaveProperty(field);
      }
    });
  });

  describe('GET /users/friends/requests', () => {
    it('splits pending requests into incoming and outgoing', async () => {
      const me = await createUser(t, { prefix: 'frl' });
      const sender = await createUser(t, { prefix: 'frlin' });
      const target = await createUser(t, { prefix: 'frlout' });
      const friend = await createUser(t, { prefix: 'frlfriend' });
      const incoming = await requestFriend(t, sender, me);
      const outgoing = await requestFriend(t, me, target);
      await befriend(t, me, friend);

      const res = await api(t, 'get', '/users/friends/requests', me).expect(
        200,
      );

      expect(data(res).incoming).toEqual([
        expect.objectContaining({
          id: incoming.id,
          requester: expect.objectContaining({ id: sender.id }),
        }),
      ]);
      expect(data(res).outgoing).toEqual([
        expect.objectContaining({
          id: outgoing.id,
          addressee: expect.objectContaining({ id: target.id }),
        }),
      ]);
    });
  });

  describe('POST /users/friends/requests/:id/accept', () => {
    it('accepts and notifies both users', async () => {
      const a = await createUser(t, { prefix: 'fra' });
      const b = await createUser(t, { prefix: 'frab' });
      const request = await requestFriend(t, a, b);
      const aSocket = await connectSocket(t, a);
      const bSocket = await connectSocket(t, b);
      const toA = waitForEvent(aSocket, 'friend.request.accepted');
      const toB = waitForEvent(bSocket, 'friend.request.accepted');

      const res = await api(
        t,
        'post',
        `/users/friends/requests/${request.id}/accept`,
        b,
      ).expect(201);

      expect(data(res)).toMatchObject({
        id: request.id,
        status: FriendshipStatus.ACCEPTED,
      });
      expect((await toA).status).toBe(FriendshipStatus.ACCEPTED);
      expect((await toB).id).toBe(request.id);
      expect((await findFriendship(t, request.id))?.status).toBe(
        FriendshipStatus.ACCEPTED,
      );
    });

    it('only the addressee can accept', async () => {
      const a = await createUser(t, { prefix: 'fraown' });
      const b = await createUser(t, { prefix: 'fraownb' });
      const request = await requestFriend(t, a, b);

      const res = await api(
        t,
        'post',
        `/users/friends/requests/${request.id}/accept`,
        a,
      );

      expectError(res, 403, ErrorCodes.FRIEND_REQUEST_NOT_RECIPIENT);
      expect((await findFriendship(t, request.id))?.status).toBe(
        FriendshipStatus.PENDING,
      );
    });

    it('answers 404 for an unknown request', async () => {
      const me = await createUser(t, { prefix: 'fra404' });

      const res = await api(
        t,
        'post',
        `/users/friends/requests/${randomUUID()}/accept`,
        me,
      );

      expectError(res, 404, ErrorCodes.FRIEND_REQUEST_NOT_FOUND);
    });
  });

  describe('POST /users/friends/requests/:id/decline', () => {
    it('lets the addressee decline: the request is removed and both are told', async () => {
      const a = await createUser(t, { prefix: 'frd' });
      const b = await createUser(t, { prefix: 'frdb' });
      const request = await requestFriend(t, a, b);
      const aSocket = await connectSocket(t, a);
      const bSocket = await connectSocket(t, b);
      const toA = waitForEvent(aSocket, 'friend.request.declined');
      const toB = waitForEvent(bSocket, 'friend.request.declined');

      const res = await api(
        t,
        'post',
        `/users/friends/requests/${request.id}/decline`,
        b,
      ).expect(201);

      expect(data(res)).toEqual({ success: true });
      expect(await toA).toEqual({ id: request.id });
      expect(await toB).toEqual({ id: request.id });
      expect(await findFriendship(t, request.id)).toBeNull();
    });

    it('lets the requester cancel their own request', async () => {
      const a = await createUser(t, { prefix: 'frdc' });
      const b = await createUser(t, { prefix: 'frdcb' });
      const request = await requestFriend(t, a, b);

      await api(
        t,
        'post',
        `/users/friends/requests/${request.id}/decline`,
        a,
      ).expect(201);

      expect(await findFriendship(t, request.id)).toBeNull();
    });

    it('forbids anyone else and answers 404 for unknown requests', async () => {
      const a = await createUser(t, { prefix: 'frdx' });
      const b = await createUser(t, { prefix: 'frdxb' });
      const stranger = await createUser(t, { prefix: 'frdxs' });
      const request = await requestFriend(t, a, b);

      expectError(
        await api(
          t,
          'post',
          `/users/friends/requests/${request.id}/decline`,
          stranger,
        ),
        403,
        ErrorCodes.FRIEND_REQUEST_FORBIDDEN,
      );
      expect(await findFriendship(t, request.id)).not.toBeNull();

      expectError(
        await api(
          t,
          'post',
          `/users/friends/requests/${randomUUID()}/decline`,
          a,
        ),
        404,
        ErrorCodes.FRIEND_REQUEST_NOT_FOUND,
      );
    });
  });

  describe('GET /users/friends and DELETE /users/friends/:friendId', () => {
    it('lists friends from both directions, never pending requests', async () => {
      const me = await createUser(t, { prefix: 'frlist' });
      const asked = await createUser(t, { prefix: 'frlista' });
      const asker = await createUser(t, { prefix: 'frlistb' });
      const pending = await createUser(t, { prefix: 'frlistp' });
      await befriend(t, me, asked);
      await befriend(t, asker, me);
      await requestFriend(t, me, pending);

      const res = await api(t, 'get', '/users/friends', me).expect(200);

      expect(ids(data(res)).sort()).toEqual([asked.id, asker.id].sort());
    });

    it('removes a friendship in either direction and notifies both', async () => {
      const me = await createUser(t, { prefix: 'frrm' });
      const friend = await createUser(t, { prefix: 'frrmf' });
      const friendship = await befriend(t, friend, me);
      const meSocket = await connectSocket(t, me);
      const friendSocket = await connectSocket(t, friend);
      const toMe = waitForEvent(meSocket, 'friend.removed');
      const toFriend = waitForEvent(friendSocket, 'friend.removed');

      const res = await api(
        t,
        'delete',
        `/users/friends/${friend.id}`,
        me,
      ).expect(200);

      expect(data(res)).toEqual({ success: true });
      expect(await toMe).toEqual({ friendId: friend.id });
      expect(await toFriend).toEqual({ friendId: me.id });
      expect(await findFriendship(t, friendship.id)).toBeNull();
      expect(data(await api(t, 'get', '/users/friends', me))).toEqual([]);
    });

    it('does not cancel a pending request', async () => {
      const me = await createUser(t, { prefix: 'frrmp' });
      const other = await createUser(t, { prefix: 'frrmpo' });
      const request = await requestFriend(t, me, other);

      await api(t, 'delete', `/users/friends/${other.id}`, me).expect(200);

      expect((await findFriendship(t, request.id))?.status).toBe(
        FriendshipStatus.PENDING,
      );
    });
  });
});
