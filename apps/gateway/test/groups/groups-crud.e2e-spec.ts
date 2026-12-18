import { ConversationMember, Message } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { connectSocket, expectNoEvent, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, updateUserRow } from '../utils/users';
import {
  closeSocketsAndApp,
  createChannel,
  createGroup,
  createRole,
  createSection,
  giveRole,
  groupsService,
  memberIds,
  repos,
  setupGroup,
  updateMemberRow,
} from './helpers';

describe('Groups: create, read, update, delete (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await closeSocketsAndApp(t);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('POST /groups', () => {
    it('creates the group with the caller as owner and notifies every member', async () => {
      const owner = await createUser(t, { prefix: 'crowner' });
      const friend = await createUser(t, { prefix: 'crfriend' });
      const friendSocket = await connectSocket(t, friend);
      const created = waitForEvent(friendSocket, 'group.created');

      const res = await api(t, 'post', '/groups', owner, {
        name: '  rocket club  ',
        description: 'launch talk',
        // The owner in the list is not added twice.
        memberUserIds: [friend.id, owner.id],
        avatarUrl: 'https://bucket.e2e.invalid/g.png',
        avatarThumbnailUrl: 'https://bucket.e2e.invalid/g_thumb.png',
      }).expect(201);

      const group = data(res);
      expect(group).toMatchObject({
        name: 'rocket club',
        description: 'launch talk',
        ownerId: owner.id,
        iconLetter: 'R',
        avatarUrl: 'https://bucket.e2e.invalid/g.png',
        avatarThumbnailUrl: 'https://bucket.e2e.invalid/g_thumb.png',
        channels: [],
        roles: [],
        sections: [],
      });
      expect(memberIds(group)).toEqual([owner.id, friend.id].sort());
      const ownerMember = group.members.find((m: any) => m.userId === owner.id);
      expect(ownerMember).toMatchObject({
        role: 'owner',
        user: { id: owner.id, username: owner.username },
      });
      expect(group.members.find((m: any) => m.userId === friend.id).role).toBe(
        'member',
      );

      const event = await created;
      expect(event.id).toBe(group.id);
      expect(
        await repos(t).members.count({ where: { groupId: group.id } }),
      ).toBe(2);
    });

    it('falls back to the letter G when the name has no first character', async () => {
      const owner = await createUser(t);
      const group = await createGroup(t, owner, [], {
        name: '   ',
        memberUserIds: undefined,
      });

      expect(group.iconLetter).toBe('G');
      expect(group.members).toHaveLength(1);
    });

    it('requires a session', async () => {
      const res = await api(t, 'post', '/groups', null, { name: 'x' }).expect(
        401,
      );
      expect(res.body.errorCode).toBe(ErrorCodes.NOT_AUTHENTICATED);
    });
  });

  describe('GET /groups', () => {
    it('returns an empty list for a user without groups', async () => {
      const loner = await createUser(t);
      const res = await api(t, 'get', '/groups', loner).expect(200);
      expect(data(res)).toEqual([]);
    });

    it('returns each group with members, channels, roles and sections', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'list');
      const channel = await createChannel(t, owner, groupId);
      const role = await createRole(t, owner, groupId, { name: 'Mod' });
      const section = await createSection(t, owner, groupId);

      const res = await api(t, 'get', '/groups', members[0]).expect(200);
      const group = data(res).find((g: any) => g.id === groupId);

      expect(memberIds(group)).toEqual([owner.id, members[0].id].sort());
      expect(group.channels.map((c: any) => c.id)).toEqual([channel.id]);
      expect(group.roles.map((r: any) => r.id)).toEqual([role.id]);
      expect(group.sections.map((s: any) => s.id)).toEqual([section.id]);
    });

    it('hides ghost members from plain members but not from the ghost, owner or admins', async () => {
      const { owner, members, groupId } = await setupGroup(t, 3, 'ghost');
      const [ghost, plain, groupAdmin] = members;
      await updateMemberRow(t, groupId, ghost.id, { isGhost: true });
      await updateMemberRow(t, groupId, groupAdmin.id, {
        role: 'admin' as any,
      });
      const platformAdmin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [platformAdmin.id],
      }).expect(201);

      const seenBy = async (user: typeof owner) => {
        const res = await api(t, 'get', '/groups', user).expect(200);
        const group = data(res).find((g: any) => g.id === groupId);
        return group.members.map((m: any) => m.userId) as string[];
      };

      expect(await seenBy(plain)).not.toContain(ghost.id);
      expect(await seenBy(ghost)).toContain(ghost.id);
      expect(await seenBy(owner)).toContain(ghost.id);
      expect(await seenBy(groupAdmin)).toContain(ghost.id);
      expect(await seenBy(platformAdmin)).toContain(ghost.id);
    });
  });

  describe('PATCH /groups/:id', () => {
    it('lets the owner rename the group and pushes the new state to members', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'upd');
      const socket = await connectSocket(t, members[0]);
      const updated = waitForEvent(
        socket,
        'group.updated',
        (g) => g.id === groupId,
      );

      const res = await api(t, 'patch', `/groups/${groupId}`, owner, {
        name: ' nebula ',
        description: 'new description',
        avatarUrl: 'https://bucket.e2e.invalid/a.png',
        avatarThumbnailUrl: 'https://bucket.e2e.invalid/a_t.png',
      }).expect(200);

      expect(data(res)).toMatchObject({
        id: groupId,
        name: 'nebula',
        iconLetter: 'N',
        description: 'new description',
        avatarUrl: 'https://bucket.e2e.invalid/a.png',
        avatarThumbnailUrl: 'https://bucket.e2e.invalid/a_t.png',
      });
      expect(data(res).members).toHaveLength(2);
      expect((await updated).name).toBe('nebula');
      const row = await repos(t).groups.findOneByOrFail({ id: groupId });
      expect(row.name).toBe('nebula');
    });

    it('keeps the optional fields when only the name is sent', async () => {
      const owner = await createUser(t);
      const group = await createGroup(t, owner, [], {
        name: 'keep',
        description: 'stays',
        avatarUrl: 'https://bucket.e2e.invalid/k.png',
      });

      const res = await api(t, 'patch', `/groups/${group.id}`, owner, {
        name: '',
      }).expect(200);

      expect(data(res)).toMatchObject({
        name: '',
        iconLetter: 'G',
        description: 'stays',
        avatarUrl: 'https://bucket.e2e.invalid/k.png',
      });
    });

    it('allows a member holding a manage_group role', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'updrole');
      await giveRole(t, owner, groupId, members[0], {
        permissions: ['manage_group'],
      });

      const res = await api(t, 'patch', `/groups/${groupId}`, members[0], {
        name: 'by manager',
      }).expect(200);
      expect(data(res).name).toBe('by manager');
    });

    it('rejects plain members and outsiders', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'updno');
      const outsider = await createUser(t);

      for (const caller of [members[0], outsider]) {
        const res = await api(t, 'patch', `/groups/${groupId}`, caller, {
          name: 'nope',
        }).expect(403);
        expect(res.body).toMatchObject({
          errorCode: ErrorCodes.GROUP_PERMISSION_DENIED,
          message: 'You lack the required permission: manage_group',
        });
      }
    });

    it('service: rejects a missing group and a caller without manage_group', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'updsvc');
      const service = groupsService(t);

      await expect(
        service.updateGroup(randomUUID(), members[0].id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_NOT_FOUND });
      await expect(
        service.updateGroup(groupId, members[0].id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('DELETE /groups/:id', () => {
    it('lets the owner delete the group with its channels and messages', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'del');
      const channel = await createChannel(t, owner, groupId);
      await t.dataSource.getRepository(Message).save({
        conversationId: channel.id,
        senderId: owner.id,
        content: 'bye',
      });
      const socket = await connectSocket(t, members[0]);
      const deleted = waitForEvent(
        socket,
        'group.deleted',
        (p) => p.groupId === groupId,
      );

      await api(t, 'delete', `/groups/${groupId}`, owner).expect(204);

      expect(await deleted).toEqual({ groupId });
      expect(await repos(t).groups.countBy({ id: groupId })).toBe(0);
      expect(await repos(t).members.countBy({ groupId })).toBe(0);
      expect(await repos(t).channels.countBy({ id: channel.id })).toBe(0);
      expect(
        await t.dataSource
          .getRepository(Message)
          .countBy({ conversationId: channel.id }),
      ).toBe(0);
      expect(
        await t.dataSource
          .getRepository(ConversationMember)
          .countBy({ conversationId: channel.id }),
      ).toBe(0);
    });

    it('refuses anyone but the owner, even with manage_group', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'delno');
      await giveRole(t, owner, groupId, members[0], {
        permissions: ['manage_group'],
      });
      const socket = await connectSocket(t, owner);
      const noEvent = expectNoEvent(socket, 'group.deleted');

      const res = await api(
        t,
        'delete',
        `/groups/${groupId}`,
        members[0],
      ).expect(403);

      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_OWNER_ONLY);
      await noEvent;
      expect(await repos(t).groups.countBy({ id: groupId })).toBe(1);
    });

    it('lets a platform admin delete any group', async () => {
      const { groupId } = await setupGroup(t, 0, 'deladm');
      const admin = await createUser(t, { role: 'admin' });

      await api(t, 'delete', `/groups/${groupId}`, admin).expect(204);
      expect(await repos(t).groups.countBy({ id: groupId })).toBe(0);
    });

    it('answers 404 for an unknown group', async () => {
      const user = await createUser(t);
      const res = await api(
        t,
        'delete',
        `/groups/${randomUUID()}`,
        user,
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_NOT_FOUND);
    });
  });

  describe('PUT /groups/:id/notification-pref', () => {
    it.each([
      ['mention', false],
      ['none', true],
      ['all', false],
    ])('stores %s (muted: %s)', async (pref, muted) => {
      const { members, groupId } = await setupGroup(t, 1, 'pref');

      const res = await api(
        t,
        'put',
        `/groups/${groupId}/notification-pref`,
        members[0],
        { notificationPref: pref },
      ).expect(200);

      expect(data(res)).toMatchObject({
        userId: members[0].id,
        notificationPref: pref,
        isMuted: muted,
      });
    });

    it('answers 404 for a non-member', async () => {
      const { groupId } = await setupGroup(t, 0, 'prefno');
      const outsider = await createUser(t);

      const res = await api(
        t,
        'put',
        `/groups/${groupId}/notification-pref`,
        outsider,
        { notificationPref: 'none' },
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_MEMBER_NOT_FOUND);
    });
  });

  describe('service lookups', () => {
    it('returns null or empty results for unknown groups and members', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'lookup');
      const outsider = await createUser(t);
      const service = groupsService(t);
      const channel = await createChannel(t, owner, groupId);

      expect(await service.getGroupForUser(groupId, outsider.id)).toBeNull();
      expect(await service.getGroupMember(groupId, outsider.id)).toBeNull();
      expect(await service.getGroup(randomUUID())).toBeNull();
      expect(
        (await service.getGroupChannels(groupId)).map((c) => c.id),
      ).toEqual([channel.id]);
      expect(
        await service.getGroupChannelsForUser(groupId, outsider.id),
      ).toEqual([]);
      expect(
        await service.getGroupSectionsForUser(groupId, outsider.id),
      ).toEqual([]);
    });

    it('treats a platform admin as having every permission in groups they belong to', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'padm');
      const admin = await createUser(t);
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [admin.id],
      }).expect(201);
      const service = groupsService(t);

      expect(
        await service.hasPermission(groupId, admin.id, 'manage_roles'),
      ).toBe(false);
      await updateUserRow(t, admin.id, { role: 'admin' });
      expect(
        await service.hasPermission(groupId, admin.id, 'manage_roles'),
      ).toBe(true);
    });
  });
});
