import { ConversationMember } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { connectSocket, expectNoEvent, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';
import {
  closeSocketsAndApp,
  createChannel,
  findMemberRow,
  giveRole,
  groupsService,
  repos,
  setupGroup,
  updateMemberRow,
} from './helpers';

describe('Groups: members (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await closeSocketsAndApp(t);
  });

  afterEach(() => jest.restoreAllMocks());

  const channelMembers = (conversationId: string) =>
    t.dataSource
      .getRepository(ConversationMember)
      .find({ where: { conversationId } })
      .then((rows) => rows.map((r) => r.userId).sort());

  describe('POST /groups/:id/members', () => {
    it('adds new members to the group and every channel, skipping existing ones', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'add');
      const channel = await createChannel(t, owner, groupId);
      const newcomer = await createUser(t, { prefix: 'newcomer' });
      const newcomerSocket = await connectSocket(t, newcomer);
      const ownerSocket = await connectSocket(t, owner);
      const toNewcomer = waitForEvent(
        newcomerSocket,
        'group.member.added',
        (p) => p.groupId === groupId,
      );
      const toOwner = waitForEvent(
        ownerSocket,
        'group.member.added',
        (p) => p.groupId === groupId,
      );

      const res = await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [newcomer.id, members[0].id],
      }).expect(201);

      expect(data(res)).toHaveLength(1);
      expect(data(res)[0]).toMatchObject({
        userId: newcomer.id,
        role: 'member',
        user: { id: newcomer.id, email: newcomer.email },
      });
      expect((await toNewcomer).group.id).toBe(groupId);
      expect((await toOwner).group.members).toHaveLength(3);
      expect(await channelMembers(channel.id)).toEqual(
        [owner.id, members[0].id, newcomer.id].sort(),
      );
    });

    it('does not duplicate a channel membership that already exists', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'adddup');
      const channel = await createChannel(t, owner, groupId);
      const user = await createUser(t);
      await t.dataSource
        .getRepository(ConversationMember)
        .save({ conversationId: channel.id, userId: user.id });

      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [user.id],
      }).expect(201);

      expect(await channelMembers(channel.id)).toEqual(
        [owner.id, user.id].sort(),
      );
    });

    it('rejects callers outside the group and unknown groups', async () => {
      const { groupId } = await setupGroup(t, 0, 'addno');
      const outsider = await createUser(t);

      const denied = await api(
        t,
        'post',
        `/groups/${groupId}/members`,
        outsider,
        {
          userIds: [outsider.id],
        },
      ).expect(403);
      expect(denied.body.errorCode).toBe(ErrorCodes.NOT_GROUP_MEMBER);

      const missing = await api(
        t,
        'post',
        `/groups/${randomUUID()}/members`,
        outsider,
        { userIds: [] },
      ).expect(404);
      expect(missing.body.errorCode).toBe(ErrorCodes.GROUP_NOT_FOUND);
    });
  });

  describe('DELETE /groups/:id/members/:userId', () => {
    it('lets the owner kick a member and tells everyone', async () => {
      const { owner, members, group, groupId } = await setupGroup(t, 2, 'kick');
      const [target, bystander] = members;
      const channel = await createChannel(t, owner, groupId);
      const targetSocket = await connectSocket(t, target);
      const bystanderSocket = await connectSocket(t, bystander);
      const removed = waitForEvent(
        targetSocket,
        'group.member.removed',
        (p) => p.groupId === groupId,
      );
      const updated = waitForEvent(
        bystanderSocket,
        'group.updated',
        (g) => g.id === groupId,
      );

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${target.id}`,
        owner,
      ).expect(204);

      expect(await removed).toEqual({
        groupId,
        groupName: group.name,
        kickerRole: 'Owner',
      });
      expect((await updated).members.map((m: any) => m.userId)).not.toContain(
        target.id,
      );
      expect(await findMemberRow(t, groupId, target.id)).toBeNull();
      expect(await channelMembers(channel.id)).not.toContain(target.id);
    });

    it('labels the kicker as Admin for group admins', async () => {
      const { members, groupId } = await setupGroup(t, 2, 'kickadm');
      await updateMemberRow(t, groupId, members[0].id, {
        role: 'admin' as any,
      });
      const socket = await connectSocket(t, members[1]);
      const removed = waitForEvent(socket, 'group.member.removed');

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[1].id}`,
        members[0],
      ).expect(204);

      expect((await removed).kickerRole).toBe('Admin');
    });

    it('labels the kicker with their custom role name', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'kickrole');
      await giveRole(t, owner, groupId, members[0], {
        name: 'Bouncer',
        permissions: ['kick_members'],
      });
      const socket = await connectSocket(t, members[1]);
      const removed = waitForEvent(socket, 'group.member.removed');

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[1].id}`,
        members[0],
      ).expect(204);

      expect((await removed).kickerRole).toBe('Bouncer');
    });

    it('labels the kicker as Member when the permission is held directly', async () => {
      const { members, groupId } = await setupGroup(t, 2, 'kickperm');
      await updateMemberRow(t, groupId, members[0].id, {
        permissions: ['kick_members'],
      });
      const socket = await connectSocket(t, members[1]);
      const removed = waitForEvent(socket, 'group.member.removed');

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[1].id}`,
        members[0],
      ).expect(204);

      expect((await removed).kickerRole).toBe('Member');
    });

    it('falls back to Member when the kicker only holds a stale role id', async () => {
      const { members, groupId } = await setupGroup(t, 2, 'kickstale');
      await updateMemberRow(t, groupId, members[0].id, {
        permissions: ['kick_members'],
        roleIds: [randomUUID()],
      });
      const socket = await connectSocket(t, members[1]);
      const removed = waitForEvent(socket, 'group.member.removed');

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[1].id}`,
        members[0],
      ).expect(204);

      expect((await removed).kickerRole).toBe('Member');
    });

    it('only lets the owner remove an admin', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'kickadm2');
      await updateMemberRow(t, groupId, members[0].id, {
        role: 'admin' as any,
      });
      await updateMemberRow(t, groupId, members[1].id, {
        role: 'admin' as any,
      });

      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[1].id}`,
        members[0],
      ).expect(403);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_OWNER_ONLY);

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[1].id}`,
        owner,
      ).expect(204);
    });

    it('protects the owner and platform admins', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'kickprot');
      await updateMemberRow(t, groupId, members[0].id, {
        role: 'admin' as any,
      });
      const platformAdmin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [platformAdmin.id],
      }).expect(201);

      const ownerKick = await api(
        t,
        'delete',
        `/groups/${groupId}/members/${owner.id}`,
        members[0],
      ).expect(403);
      expect(ownerKick.body.errorCode).toBe(
        ErrorCodes.CANNOT_REMOVE_GROUP_OWNER,
      );

      const adminKick = await api(
        t,
        'delete',
        `/groups/${groupId}/members/${platformAdmin.id}`,
        owner,
      ).expect(403);
      expect(adminKick.body.errorCode).toBe(
        ErrorCodes.CANNOT_REMOVE_PLATFORM_ADMIN,
      );

      // The owner cannot leave their own group either.
      const ownerLeave = await api(
        t,
        'delete',
        `/groups/${groupId}/members/${owner.id}`,
        owner,
      ).expect(403);
      expect(ownerLeave.body.errorCode).toBe(
        ErrorCodes.CANNOT_REMOVE_GROUP_OWNER,
      );
    });

    it('lets a platform admin in the group remove even the owner', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'kickpa');
      const platformAdmin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [platformAdmin.id],
      }).expect(201);
      const socket = await connectSocket(t, owner);
      const removed = waitForEvent(socket, 'group.member.removed');

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${owner.id}`,
        platformAdmin,
      ).expect(204);

      expect((await removed).kickerRole).toBe('Member');
      expect(await findMemberRow(t, groupId, owner.id)).toBeNull();
    });

    it('answers 404 when the target is not in the group', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'kick404');
      const stranger = await createUser(t);

      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/members/${stranger.id}`,
        owner,
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_MEMBER_NOT_FOUND);
    });

    it('rejects plain members trying to kick', async () => {
      const { members, groupId } = await setupGroup(t, 2, 'kickno');
      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[1].id}`,
        members[0],
      ).expect(403);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_PERMISSION_DENIED);
      expect(await findMemberRow(t, groupId, members[1].id)).not.toBeNull();
    });

    it('lets a member who can kick leave the group themselves', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'leave');
      await updateMemberRow(t, groupId, members[0].id, {
        permissions: ['kick_members'],
      });

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[0].id}`,
        members[0],
      ).expect(204);
      expect(await findMemberRow(t, groupId, members[0].id)).toBeNull();
    });

    // KNOWN BUG: chat-web leaves a group through this same endpoint
    // (removeGroupMember, "kick or leave"), but the route is guarded by
    // @Permissions(KICK_MEMBERS), so a plain member gets 403 and can never
    // leave. GroupsService.removeMember itself allows self-removal.
    it.failing('lets a plain member leave the group', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'leavebug');

      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${members[0].id}`,
        members[0],
      ).expect(204);
    });

    it('service: rejects a missing group, an outsider and a member without kick_members', async () => {
      const { members, groupId } = await setupGroup(t, 2, 'kicksvc');
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.removeMember(randomUUID(), members[0].id, members[1].id),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_NOT_FOUND });
      await expect(
        service.removeMember(groupId, outsider.id, members[1].id),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.removeMember(groupId, members[0].id, members[1].id),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('PUT /groups/:id/ghost', () => {
    it('is reserved for platform admins', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'ghostno');

      const res = await api(t, 'put', `/groups/${groupId}/ghost`, owner).expect(
        403,
      );
      expect(res.body.errorCode).toBe(ErrorCodes.GHOST_MODE_ADMIN_ONLY);
    });

    it('needs the platform admin to be a member', async () => {
      const { groupId } = await setupGroup(t, 0, 'ghost404');
      const admin = await createUser(t, { role: 'admin' });

      const res = await api(t, 'put', `/groups/${groupId}/ghost`, admin).expect(
        404,
      );
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_MEMBER_NOT_FOUND);
    });

    it('toggles ghost mode on and off and pushes the group to members', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'ghost');
      const admin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [admin.id],
      }).expect(201);
      const ownerSocket = await connectSocket(t, owner);

      const updated = waitForEvent(
        ownerSocket,
        'group.updated',
        (g) => g.id === groupId,
      );
      const on = await api(t, 'put', `/groups/${groupId}/ghost`, admin).expect(
        200,
      );
      expect(data(on)).toEqual({ success: true });
      expect((await findMemberRow(t, groupId, admin.id))?.isGhost).toBe(true);
      expect(await groupsService(t).isGhostAdmin(groupId, admin.id)).toBe(true);
      // The owner still sees the ghost.
      expect((await updated).members.map((m: any) => m.userId)).toContain(
        admin.id,
      );

      await api(t, 'put', `/groups/${groupId}/ghost`, admin).expect(200);
      expect((await findMemberRow(t, groupId, admin.id))?.isGhost).toBe(false);
      expect(await groupsService(t).isGhostAdmin(groupId, owner.id)).toBe(
        false,
      );
    });

    it('hides and restores the admin voice presence in that group', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'ghostvc');
      const admin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [admin.id],
      }).expect(201);
      const voice = {
        groupId,
        channelId: randomUUID(),
        isMuted: true,
        isDeafened: false,
      };
      const redis = t.redis.getClient();
      await redis.hset('voice_states', admin.id, JSON.stringify(voice));
      const ownerSocket = await connectSocket(t, owner);
      const adminSocket = await connectSocket(t, admin);

      try {
        const hidden = waitForEvent(
          ownerSocket,
          'voice.state.changed',
          (p) => p.userId === admin.id,
        );
        const privateState = waitForEvent(
          adminSocket,
          'voice.state.changed',
          (p) => p.userId === admin.id && p.channelId !== null,
        );
        await api(t, 'put', `/groups/${groupId}/ghost`, admin).expect(200);
        expect(await hidden).toMatchObject({ groupId, channelId: null });
        expect(await privateState).toMatchObject({
          channelId: voice.channelId,
          isMuted: true,
        });

        const restored = waitForEvent(
          ownerSocket,
          'voice.state.changed',
          (p) => p.userId === admin.id,
        );
        await api(t, 'put', `/groups/${groupId}/ghost`, admin).expect(200);
        expect(await restored).toMatchObject({
          groupId,
          channelId: voice.channelId,
        });
      } finally {
        await redis.hdel('voice_states', admin.id);
      }
    });

    it('ignores voice states in other groups and unreadable ones', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'ghostvc2');
      const admin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [admin.id],
      }).expect(201);
      const redis = t.redis.getClient();
      const ownerSocket = await connectSocket(t, owner);

      try {
        await redis.hset(
          'voice_states',
          admin.id,
          JSON.stringify({ groupId: randomUUID(), channelId: randomUUID() }),
        );
        const none = expectNoEvent(
          ownerSocket,
          'voice.state.changed',
          (p) => p.userId === admin.id,
        );
        await api(t, 'put', `/groups/${groupId}/ghost`, admin).expect(200);
        await none;

        await redis.hset('voice_states', admin.id, '{not json');
        const res = await api(
          t,
          'put',
          `/groups/${groupId}/ghost`,
          admin,
        ).expect(200);
        expect(data(res)).toEqual({ success: true });
      } finally {
        await redis.hdel('voice_states', admin.id);
      }
    });
  });

  describe('POST /admin/groups/:groupId/members (direct add)', () => {
    it('adds the user to the group and its channels', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'direct');
      const channel = await createChannel(t, owner, groupId);
      const admin = await createUser(t, { role: 'admin' });
      const user = await createUser(t);

      const res = await api(
        t,
        'post',
        `/admin/groups/${groupId}/members`,
        admin,
        { userId: user.id },
      ).expect(201);

      expect(data(res).member).toMatchObject({
        userId: user.id,
        role: 'member',
      });
      expect(await channelMembers(channel.id)).toContain(user.id);

      const again = await api(
        t,
        'post',
        `/admin/groups/${groupId}/members`,
        admin,
        { userId: user.id },
      ).expect(409);
      expect(again.body.errorCode).toBe(ErrorCodes.ALREADY_GROUP_MEMBER);
    });

    it('answers 404 for an unknown group and skips existing channel rows', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'direct2');
      const channel = await createChannel(t, owner, groupId);
      const user = await createUser(t);
      await t.dataSource
        .getRepository(ConversationMember)
        .save({ conversationId: channel.id, userId: user.id });
      const service = groupsService(t);

      await expect(
        service.directAddMember(randomUUID(), user.id),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_NOT_FOUND });

      const added = await service.directAddMember(groupId, user.id);
      expect(added.userId).toBe(user.id);
      expect(await channelMembers(channel.id)).toEqual(
        [owner.id, user.id].sort(),
      );
      expect(await repos(t).members.countBy({ groupId })).toBe(2);
    });
  });
});
