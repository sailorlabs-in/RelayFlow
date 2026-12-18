import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { connectSocket, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';
import {
  closeSocketsAndApp,
  createChannel,
  createRole,
  createSection,
  giveRole,
  groupsService,
  repos,
  setupGroup,
  updateMemberRow,
} from './helpers';

describe('Groups: sections (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await closeSocketsAndApp(t);
  });

  describe('POST /groups/:id/sections', () => {
    it('creates a section and tells the members', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'secc');
      const socket = await connectSocket(t, members[0]);
      const created = waitForEvent(
        socket,
        'group.section.created',
        (p) => p.groupId === groupId,
      );

      const res = await api(t, 'post', `/groups/${groupId}/sections`, owner, {
        name: '  Daily Talks ',
      }).expect(201);

      expect(data(res)).toMatchObject({
        groupId,
        name: 'Daily Talks',
        allowedRoleIds: [],
        position: 0,
      });
      expect((await created).section.id).toBe(data(res).id);
    });

    it('stores the allowed roles and lets manage_channels holders create', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'secc2');
      const role = await giveRole(t, owner, groupId, members[0], {
        permissions: ['manage_channels'],
      });

      const section = await createSection(t, members[0], groupId, {
        allowedRoleIds: [role.id],
      });
      expect(section.allowedRoleIds).toEqual([role.id]);
    });

    it('rejects plain members (guard) and, in the service, outsiders', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'seccno');
      const outsider = await createUser(t);

      const res = await api(
        t,
        'post',
        `/groups/${groupId}/sections`,
        members[0],
        { name: 'x' },
      ).expect(403);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_PERMISSION_DENIED);

      const service = groupsService(t);
      await expect(
        service.createSection(groupId, outsider.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.createSection(groupId, members[0].id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('PATCH /groups/:id/sections/:sectionId', () => {
    it('updates the name, roles and position', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'secu');
      const section = await createSection(t, owner, groupId);
      const role = await createRole(t, owner, groupId);
      const socket = await connectSocket(t, members[0]);
      const updated = waitForEvent(
        socket,
        'group.section.updated',
        (p) => p.section.id === section.id,
      );

      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/sections/${section.id}`,
        owner,
        { name: ' Renamed ', allowedRoleIds: [role.id], position: 4 },
      ).expect(200);

      expect(data(res)).toMatchObject({
        name: 'Renamed',
        allowedRoleIds: [role.id],
        position: 4,
      });
      expect((await updated).section.position).toBe(4);
    });

    it('keeps everything when nothing is sent', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'secu2');
      const section = await createSection(t, owner, groupId, {
        name: 'Same',
      });

      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/sections/${section.id}`,
        owner,
        {},
      ).expect(200);
      expect(data(res)).toMatchObject({ name: 'Same', position: 0 });
    });

    it('answers 404 for an unknown section', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'secu404');
      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/sections/${randomUUID()}`,
        owner,
        { name: 'x' },
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.CATEGORY_NOT_FOUND);
    });

    it('service: rejects outsiders and members without manage_channels', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'secusvc');
      const section = await createSection(t, owner, groupId);
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.updateSection(groupId, section.id, outsider.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.updateSection(groupId, section.id, members[0].id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('DELETE /groups/:id/sections/:sectionId', () => {
    it('deletes the section and moves its channels out of it', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'secd');
      const section = await createSection(t, owner, groupId);
      const channel = await createChannel(t, owner, groupId, {
        sectionId: section.id,
      });
      const socket = await connectSocket(t, members[0]);
      const deleted = waitForEvent(socket, 'group.section.deleted');

      await api(
        t,
        'delete',
        `/groups/${groupId}/sections/${section.id}`,
        owner,
      ).expect(204);

      expect(await deleted).toEqual({ groupId, sectionId: section.id });
      expect(await repos(t).sections.countBy({ id: section.id })).toBe(0);
      const row = await repos(t).channels.findOneByOrFail({ id: channel.id });
      expect(row.sectionId).toBeNull();
    });

    it('answers 404 for an unknown section', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'secd404');
      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/sections/${randomUUID()}`,
        owner,
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.CATEGORY_NOT_FOUND);
    });

    it('service: rejects outsiders and members without manage_channels', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'secdsvc');
      const section = await createSection(t, owner, groupId);
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.deleteSection(groupId, section.id, outsider.id),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.deleteSection(groupId, section.id, members[0].id),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('POST /groups/:id/sections/reorder', () => {
    it('stores the new order and broadcasts it', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'secr');
      const a = await createSection(t, owner, groupId, { name: 'A' });
      const b = await createSection(t, owner, groupId, { name: 'B' });
      const c = await createSection(t, owner, groupId, { name: 'C' });
      const socket = await connectSocket(t, members[0]);
      const reordered = waitForEvent(socket, 'group.sections.reordered');

      const res = await api(
        t,
        'post',
        `/groups/${groupId}/sections/reorder`,
        owner,
        { sectionIds: [c.id, a.id, b.id] },
      ).expect(201);

      expect(data(res).map((s: any) => [s.name, s.position])).toEqual([
        ['C', 0],
        ['A', 1],
        ['B', 2],
      ]);
      expect((await reordered).sections).toHaveLength(3);
    });

    it('service: rejects outsiders and members without manage_channels', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'secrsvc');
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.reorderSections(groupId, outsider.id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.reorderSections(groupId, members[0].id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('section visibility', () => {
    it('shows restricted sections only to their roles, admins and the owner', async () => {
      const { owner, members, groupId } = await setupGroup(t, 3, 'secv');
      const [insider, plain, admin] = members;
      const role = await giveRole(t, owner, groupId, insider, {});
      await updateMemberRow(t, groupId, admin.id, { role: 'admin' as any });
      const open = await createSection(t, owner, groupId, { name: 'Open' });
      const restricted = await createSection(t, owner, groupId, {
        name: 'Restricted',
        allowedRoleIds: [role.id],
      });
      const service = groupsService(t);
      const ids = async (userId: string) =>
        (await service.getGroupSectionsForUser(groupId, userId)).map(
          (s) => s.id,
        );

      expect(await ids(plain.id)).toEqual([open.id]);
      expect(await ids(insider.id)).toEqual([open.id, restricted.id]);
      expect(await ids(admin.id)).toEqual([open.id, restricted.id]);
      expect(await ids(owner.id)).toEqual([open.id, restricted.id]);

      const res = await api(t, 'get', '/groups', plain).expect(200);
      const group = data(res).find((g: any) => g.id === groupId);
      expect(group.sections.map((s: any) => s.id)).toEqual([open.id]);
    });
  });
});
