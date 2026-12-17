import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { connectSocket, expectNoEvent, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, type TestUser } from '../utils/users';
import {
  assignRoles,
  closeSocketsAndApp,
  createChannel,
  createRole,
  findMemberRow,
  groupsService,
  repos,
  setupGroup,
  updateMemberRow,
} from './helpers';

describe('Groups: roles (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await closeSocketsAndApp(t);
  });

  afterEach(() => jest.restoreAllMocks());

  /**
   * owner; `manager` holds "Manager" (priority 1, manage_roles + kick);
   * roles "Mid" (2) and "Low" (3) exist; `member` is a plain member.
   */
  async function hierarchy(prefix: string) {
    const { owner, members, groupId } = await setupGroup(t, 2, prefix);
    const [manager, member] = members;
    const managerRole = await createRole(t, owner, groupId, {
      name: 'Manager',
      permissions: ['manage_roles', 'kick_members'],
    });
    const mid = await createRole(t, owner, groupId, { name: 'Mid' });
    const low = await createRole(t, owner, groupId, { name: 'Low' });
    await assignRoles(t, owner, groupId, manager.id, [managerRole.id]);
    return { owner, manager, member, groupId, managerRole, mid, low };
  }

  const expectError = (res: { body: { errorCode: string } }, code: string) =>
    expect(res.body.errorCode).toBe(code);

  describe('POST /groups/:id/roles', () => {
    it('creates roles with defaults and stacks them below existing ones', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'rolec');
      const socket = await connectSocket(t, members[0]);
      const created = waitForEvent(
        socket,
        'group.role.created',
        (p) => p.groupId === groupId,
      );

      const first = data(
        await api(t, 'post', `/groups/${groupId}/roles`, owner, {
          name: '  Helper  ',
        }).expect(201),
      );
      expect(first).toMatchObject({
        groupId,
        name: 'Helper',
        color: '#7289da',
        permissions: [],
        hierarchyPriority: 1,
        priority: 1,
        colorPriority: 0,
      });
      expect((await created).role.id).toBe(first.id);

      const second = await createRole(t, owner, groupId, {
        color: '#ff0000',
        permissions: ['send_messages'],
        colorPriority: 4,
        hierarchyPriority: 0,
      });
      expect(second).toMatchObject({
        color: '#ff0000',
        permissions: ['send_messages'],
        colorPriority: 4,
        hierarchyPriority: 2,
      });

      const explicit = await createRole(t, owner, groupId, {
        hierarchyPriority: 9,
      });
      expect(explicit.hierarchyPriority).toBe(9);

      const list = data(
        await api(t, 'get', `/groups/${groupId}/roles`, members[0]).expect(200),
      );
      expect(list.map((r: any) => r.id)).toEqual([
        first.id,
        second.id,
        explicit.id,
      ]);
    });

    it('lets a manager create roles below their own with permissions they hold', async () => {
      const { manager, groupId } = await hierarchy('rolecm');

      const plain = await createRole(t, manager, groupId, { name: 'Below' });
      expect(plain.hierarchyPriority).toBe(4);

      const withPerms = await createRole(t, manager, groupId, {
        permissions: ['kick_members'],
        hierarchyPriority: 2,
      });
      expect(withPerms).toMatchObject({
        permissions: ['kick_members'],
        hierarchyPriority: 2,
      });
    });

    it('stops a manager from creating a role at or above their own', async () => {
      const { manager, groupId } = await hierarchy('rolech');

      const res = await api(t, 'post', `/groups/${groupId}/roles`, manager, {
        name: 'Equal',
        hierarchyPriority: 1,
      }).expect(403);
      expectError(res, ErrorCodes.ROLE_HIERARCHY_VIOLATION);
    });

    it('stops a manager from granting a permission they do not hold', async () => {
      const { manager, groupId } = await hierarchy('rolecp');

      const res = await api(t, 'post', `/groups/${groupId}/roles`, manager, {
        name: 'Powerful',
        permissions: ['manage_group'],
      }).expect(403);
      expectError(res, ErrorCodes.PERMISSION_NOT_HELD);
      expect(res.body.message).toContain('manage_group');
    });

    it('lets a platform admin member skip the hierarchy checks', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'rolecpa');
      const admin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [admin.id],
      }).expect(201);

      const role = await createRole(t, admin, groupId, {
        permissions: ['manage_group'],
        hierarchyPriority: 1,
      });
      expect(role.hierarchyPriority).toBe(1);
    });

    it('rejects plain members (guard) and, in the service, outsiders', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'rolecno');
      const outsider = await createUser(t);

      const res = await api(t, 'post', `/groups/${groupId}/roles`, members[0], {
        name: 'x',
      }).expect(403);
      expectError(res, ErrorCodes.GROUP_PERMISSION_DENIED);

      const service = groupsService(t);
      await expect(
        service.createRole(groupId, outsider.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.createRole(groupId, members[0].id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('PATCH /groups/:id/roles/:roleId', () => {
    it('lets the owner change every field and broadcasts the role', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'roleu');
      const role = await createRole(t, owner, groupId, { name: 'Old' });
      const socket = await connectSocket(t, members[0]);
      const updated = waitForEvent(
        socket,
        'group.role.updated',
        (p) => p.role.id === role.id,
      );

      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/roles/${role.id}`,
        owner,
        {
          name: ' New ',
          color: '#00ff00',
          permissions: ['invite_members'],
          colorPriority: 2,
          hierarchyPriority: 7,
        },
      ).expect(200);

      expect(data(res)).toMatchObject({
        name: 'New',
        color: '#00ff00',
        permissions: ['invite_members'],
        colorPriority: 2,
        hierarchyPriority: 7,
        priority: 7,
      });
      expect((await updated).role.name).toBe('New');
    });

    it('keeps the old values for fields that are not sent', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'roleu2');
      const role = await createRole(t, owner, groupId, {
        color: '#123456',
        permissions: ['send_messages'],
      });

      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/roles/${role.id}`,
        owner,
        { name: 'Renamed' },
      ).expect(200);

      expect(data(res)).toMatchObject({
        name: 'Renamed',
        color: '#123456',
        permissions: ['send_messages'],
        hierarchyPriority: role.hierarchyPriority,
      });
    });

    it('answers 404 for an unknown role', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'roleu404');
      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/roles/${randomUUID()}`,
        owner,
        { name: 'x' },
      ).expect(404);
      expectError(res, ErrorCodes.ROLE_NOT_FOUND);
    });

    it('applies the hierarchy rules to managers', async () => {
      const { owner, manager, groupId, managerRole, mid, low } =
        await hierarchy('roleuh');
      const patch = (roleId: string, body: Record<string, unknown>) =>
        api(t, 'patch', `/groups/${groupId}/roles/${roleId}`, manager, body);

      expectError(
        await patch(managerRole.id, { name: 'Self' }).expect(403),
        ErrorCodes.ROLE_HIERARCHY_VIOLATION,
      );
      expectError(
        await patch(mid.id, { name: 'Up', hierarchyPriority: 1 }).expect(403),
        ErrorCodes.ROLE_HIERARCHY_VIOLATION,
      );
      expectError(
        await patch(mid.id, {
          name: 'Mid',
          permissions: ['manage_channels'],
        }).expect(403),
        ErrorCodes.PERMISSION_NOT_HELD,
      );

      const ok = await patch(mid.id, {
        name: 'Mid+',
        permissions: ['kick_members'],
        hierarchyPriority: 2,
      }).expect(200);
      expect(data(ok)).toMatchObject({
        name: 'Mid+',
        permissions: ['kick_members'],
      });

      // A role the manager holds, below their top role, stays locked.
      await assignRoles(t, owner, groupId, manager.id, [
        managerRole.id,
        low.id,
      ]);
      expectError(
        await patch(low.id, { name: 'Mine' }).expect(403),
        ErrorCodes.OWN_ROLE_LOCKED,
      );
    });

    it('service: rejects outsiders and members without manage_roles', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'roleusvc');
      const role = await createRole(t, owner, groupId);
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.updateRole(groupId, role.id, outsider.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.updateRole(groupId, role.id, members[0].id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('DELETE /groups/:id/roles/:roleId', () => {
    it('removes the role from members and channels', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'roled');
      const role = await createRole(t, owner, groupId);
      const keep = await createRole(t, owner, groupId);
      await assignRoles(t, owner, groupId, members[0].id, [role.id, keep.id]);
      const channel = await createChannel(t, owner, groupId, {
        allowedRoleIds: [role.id, keep.id],
      });
      const untouched = await createChannel(t, owner, groupId, {
        allowedRoleIds: [keep.id],
      });
      const socket = await connectSocket(t, members[1]);
      const deleted = waitForEvent(socket, 'group.role.deleted');

      await api(
        t,
        'delete',
        `/groups/${groupId}/roles/${role.id}`,
        owner,
      ).expect(204);

      expect(await deleted).toEqual({ groupId, roleId: role.id });
      expect(await repos(t).roles.countBy({ id: role.id })).toBe(0);
      expect((await findMemberRow(t, groupId, members[0].id))?.roleIds).toEqual(
        [keep.id],
      );
      const channelRow = await repos(t).channels.findOneByOrFail({
        id: channel.id,
      });
      expect(channelRow.allowedRoleIds).toEqual([keep.id]);
      const untouchedRow = await repos(t).channels.findOneByOrFail({
        id: untouched.id,
      });
      expect(untouchedRow.allowedRoleIds).toEqual([keep.id]);
    });

    it('answers 404 for an unknown role', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'roled404');
      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/roles/${randomUUID()}`,
        owner,
      ).expect(404);
      expectError(res, ErrorCodes.ROLE_NOT_FOUND);
    });

    it('applies the hierarchy rules to managers', async () => {
      const { owner, manager, groupId, managerRole, mid, low } =
        await hierarchy('roledh');
      const remove = (roleId: string) =>
        api(t, 'delete', `/groups/${groupId}/roles/${roleId}`, manager);

      expectError(
        await remove(managerRole.id).expect(403),
        ErrorCodes.ROLE_HIERARCHY_VIOLATION,
      );
      await assignRoles(t, owner, groupId, manager.id, [
        managerRole.id,
        low.id,
      ]);
      expectError(await remove(low.id).expect(403), ErrorCodes.OWN_ROLE_LOCKED);
      await remove(mid.id).expect(204);
    });

    it('service: rejects outsiders and members without manage_roles', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'roledsvc');
      const role = await createRole(t, owner, groupId);
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.deleteRole(groupId, role.id, outsider.id),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.deleteRole(groupId, role.id, members[0].id),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('POST /groups/:id/roles/reorder', () => {
    it('renumbers the roles in the given order and broadcasts it', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'roler');
      const a = await createRole(t, owner, groupId, { name: 'A' });
      const b = await createRole(t, owner, groupId, { name: 'B' });
      const c = await createRole(t, owner, groupId, { name: 'C' });
      const socket = await connectSocket(t, members[0]);
      const reordered = waitForEvent(socket, 'group.roles.reordered');

      const res = await api(
        t,
        'post',
        `/groups/${groupId}/roles/reorder`,
        owner,
        { roleIds: [c.id, a.id, b.id] },
      ).expect(201);

      expect(data(res).map((r: any) => [r.name, r.hierarchyPriority])).toEqual([
        ['C', 1],
        ['A', 2],
        ['B', 3],
      ]);
      expect((await reordered).roles.map((r: any) => r.id)).toEqual([
        c.id,
        a.id,
        b.id,
      ]);
    });

    it('rejects ids from outside the group', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'roler400');
      await createRole(t, owner, groupId);

      const res = await api(
        t,
        'post',
        `/groups/${groupId}/roles/reorder`,
        owner,
        { roleIds: [randomUUID()] },
      ).expect(400);
      expectError(res, ErrorCodes.INVALID_ROLE_IDS);
    });

    it('lets a manager reorder only the roles below their own', async () => {
      const { manager, groupId, managerRole, mid, low } =
        await hierarchy('rolerh');
      const reorder = (roleIds: string[]) =>
        api(t, 'post', `/groups/${groupId}/roles/reorder`, manager, {
          roleIds,
        });

      expectError(
        await reorder([mid.id, managerRole.id, low.id]).expect(403),
        ErrorCodes.ROLE_HIERARCHY_VIOLATION,
      );
      const res = await reorder([managerRole.id, low.id, mid.id]).expect(201);
      expect(data(res).map((r: any) => r.id)).toEqual([
        managerRole.id,
        low.id,
        mid.id,
      ]);
    });

    it('service: rejects outsiders and members without manage_roles', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'rolersvc');
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.reorderRoles(groupId, outsider.id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.reorderRoles(groupId, members[0].id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('POST /groups/:id/roles/batch', () => {
    it('updates hierarchy and color priorities', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'roleb');
      const a = await createRole(t, owner, groupId, { name: 'A' });
      const b = await createRole(t, owner, groupId, { name: 'B' });
      const socket = await connectSocket(t, members[0]);
      const reordered = waitForEvent(socket, 'group.roles.reordered');

      const res = await api(
        t,
        'post',
        `/groups/${groupId}/roles/batch`,
        owner,
        {
          roles: [
            { id: a.id, hierarchyPriority: 5, colorPriority: 1 },
            { id: b.id, colorPriority: 3 },
          ],
        },
      ).expect(201);

      const byId = Object.fromEntries(data(res).map((r: any) => [r.id, r]));
      expect(byId[a.id]).toMatchObject({
        hierarchyPriority: 5,
        priority: 5,
        colorPriority: 1,
      });
      expect(byId[b.id]).toMatchObject({
        hierarchyPriority: b.hierarchyPriority,
        colorPriority: 3,
      });
      expect((await reordered).roles).toHaveLength(2);
    });

    it('rejects ids from outside the group', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'roleb400');
      const res = await api(
        t,
        'post',
        `/groups/${groupId}/roles/batch`,
        owner,
        {
          roles: [{ id: randomUUID(), colorPriority: 1 }],
        },
      ).expect(400);
      expectError(res, ErrorCodes.INVALID_ROLE_IDS);
    });

    it('applies the hierarchy rules to managers', async () => {
      const { manager, groupId, managerRole, mid, low } =
        await hierarchy('rolebh');
      const batch = (roles: Record<string, unknown>[]) =>
        api(t, 'post', `/groups/${groupId}/roles/batch`, manager, { roles });

      expectError(
        await batch([{ id: managerRole.id, colorPriority: 9 }]).expect(403),
        ErrorCodes.ROLE_HIERARCHY_VIOLATION,
      );
      expectError(
        await batch([{ id: mid.id, hierarchyPriority: 1 }]).expect(403),
        ErrorCodes.ROLE_HIERARCHY_VIOLATION,
      );

      const res = await batch([
        // Unchanged values on the manager's own role are allowed.
        {
          id: managerRole.id,
          hierarchyPriority: managerRole.hierarchyPriority,
          colorPriority: managerRole.colorPriority,
        },
        { id: low.id },
        { id: mid.id, hierarchyPriority: 6, colorPriority: 2 },
      ]).expect(201);
      const midRow = data(res).find((r: any) => r.id === mid.id);
      expect(midRow).toMatchObject({ hierarchyPriority: 6, colorPriority: 2 });
    });

    it('service: rejects outsiders and members without manage_roles', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'rolebsvc');
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.batchUpdateRoles(groupId, outsider.id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.batchUpdateRoles(groupId, members[0].id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('POST /groups/:id/members/:userId/roles', () => {
    it('assigns roles, drops unknown ids and notifies members', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'rolea');
      const role = await createRole(t, owner, groupId);
      const socket = await connectSocket(t, members[1]);
      const updated = waitForEvent(
        socket,
        'group.member.roles.updated',
        (p) => p.userId === members[0].id,
      );

      const member = await assignRoles(t, owner, groupId, members[0].id, [
        role.id,
        randomUUID(),
      ]);

      expect(member).toMatchObject({
        userId: members[0].id,
        roleIds: [role.id],
        user: { id: members[0].id },
      });
      const event = await updated;
      expect(event).toMatchObject({ groupId, member: { roleIds: [role.id] } });
      expect((await findMemberRow(t, groupId, members[0].id))?.roleIds).toEqual(
        [role.id],
      );
    });

    it('does not reveal role changes of a ghost to plain members', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'roleag');
      const ghost = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [ghost.id],
      }).expect(201);
      await updateMemberRow(t, groupId, ghost.id, { isGhost: true });
      const role = await createRole(t, owner, groupId);
      const memberSocket = await connectSocket(t, members[0]);
      const ownerSocket = await connectSocket(t, owner);
      const hidden = expectNoEvent(
        memberSocket,
        'group.member.roles.updated',
        (p) => p.userId === ghost.id,
      );
      const seen = waitForEvent(
        ownerSocket,
        'group.member.roles.updated',
        (p) => p.userId === ghost.id,
      );

      await assignRoles(t, owner, groupId, ghost.id, [role.id]);

      await hidden;
      expect((await seen).roleIds).toEqual([role.id]);
    });

    it('answers 404 when the target is not a member', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'rolea404');
      const stranger = await createUser(t);
      const res = await api(
        t,
        'post',
        `/groups/${groupId}/members/${stranger.id}/roles`,
        owner,
        { roleIds: [] },
      ).expect(404);
      expectError(res, ErrorCodes.GROUP_MEMBER_NOT_FOUND);
    });

    it('applies the hierarchy rules to managers', async () => {
      const { owner, manager, member, groupId, managerRole, low } =
        await hierarchy('roleah');
      const assign = (target: TestUser, roleIds: string[]) =>
        api(
          t,
          'post',
          `/groups/${groupId}/members/${target.id}/roles`,
          manager,
          { roleIds },
        );

      expectError(
        await assign(member, [managerRole.id]).expect(403),
        ErrorCodes.ROLE_HIERARCHY_VIOLATION,
      );

      await assignRoles(t, owner, groupId, member.id, [managerRole.id]);
      const removal = await assign(member, []).expect(403);
      expectError(removal, ErrorCodes.ROLE_HIERARCHY_VIOLATION);
      expect(removal.body.message).toContain('remove');

      await assignRoles(t, owner, groupId, member.id, []);
      const ok = await assign(member, [low.id, randomUUID()]).expect(201);
      expect(data(ok).roleIds).toEqual([low.id]);
    });

    it('service: rejects outsiders and members without manage_roles', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'roleasvc');
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.assignRolesToMember(groupId, members[0].id, outsider.id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.assignRolesToMember(groupId, members[0].id, members[0].id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('rank and priority helpers', () => {
    it('ranks members by their strongest manage permission', async () => {
      const { owner, members, groupId } = await setupGroup(t, 5, 'rank');
      const [admin, groupMgr, chanMgr, roleMgr, plain] = members;
      const platformAdmin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [platformAdmin.id],
      }).expect(201);
      await updateMemberRow(t, groupId, admin.id, { role: 'admin' as any });
      const gm = await createRole(t, owner, groupId, {
        permissions: ['manage_group'],
      });
      const cm = await createRole(t, owner, groupId, {
        permissions: ['manage_channels'],
      });
      const rm = await createRole(t, owner, groupId, {
        permissions: ['manage_roles'],
      });
      const empty = await repos(t).roles.save({
        groupId,
        name: 'Bare',
        permissions: null as any,
        hierarchyPriority: 0,
      });
      await assignRoles(t, owner, groupId, groupMgr.id, [gm.id]);
      await assignRoles(t, owner, groupId, chanMgr.id, [cm.id]);
      await updateMemberRow(t, groupId, roleMgr.id, {
        roleIds: [rm.id, empty.id],
      });
      const service = groupsService(t);
      const rank = (userId: string) =>
        service.getMemberHighestManageRank(groupId, userId);

      expect(await rank(platformAdmin.id)).toBe(0);
      expect(await rank(owner.id)).toBe(0);
      expect(await rank(admin.id)).toBe(1);
      expect(await rank(groupMgr.id)).toBe(1);
      expect(await rank(chanMgr.id)).toBe(2);
      expect(await rank(roleMgr.id)).toBe(3);
      expect(await rank(plain.id)).toBe(4);
      expect(await rank(randomUUID())).toBe(5);
      expect(service.getPermissionsHighestManageRank(undefined as any)).toBe(4);

      const priority = (userId: string) =>
        service.getMemberHighestRolePriorityByUserId(groupId, userId);
      expect(await priority(platformAdmin.id)).toBe(0);
      expect(await priority(owner.id)).toBe(0);
      expect(await priority(admin.id)).toBe(1);
      expect(await priority(plain.id)).toBe(1000000);
      // A hierarchy priority of 0 counts as 1.
      expect(await priority(roleMgr.id)).toBe(1);
      expect(await priority(randomUUID())).toBe(-1);
      await updateMemberRow(t, groupId, plain.id, { roleIds: [randomUUID()] });
      expect(await priority(plain.id)).toBe(1000000);
    });
  });
});
