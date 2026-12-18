import { GroupPermission } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'crypto';

import { PERMISSIONS_KEY } from '../../src/app/auth/decorators/permissions.decorator';
import { RolesGuard } from '../../src/app/auth/guards/roles.guard';
import { ChatService } from '../../src/app/chat/services/chat.service';
import { api } from '../utils/http';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';
import {
  closeSocketsAndApp,
  createChannel,
  giveRole,
  groupsService,
  setupGroup,
  updateMemberRow,
} from './helpers';

describe('Groups: RolesGuard and permission checks (e2e)', () => {
  let t: TestApp;
  let guard: RolesGuard;

  beforeAll(async () => {
    t = await createTestApp();
    guard = new RolesGuard(
      t.app.get(Reflector),
      groupsService(t),
      t.app.get(ChatService),
    );
  });

  afterAll(async () => {
    await closeSocketsAndApp(t);
  });

  /** A handler carrying @Permissions(...permissions). */
  const handlerWith = (permissions?: GroupPermission[]) => {
    const handler = () => undefined;
    if (permissions) {
      Reflect.defineMetadata(PERMISSIONS_KEY, permissions, handler);
    }
    return handler;
  };

  const httpContext = (
    permissions: GroupPermission[] | undefined,
    request: Record<string, unknown>,
  ) =>
    ({
      getType: () => 'http',
      getHandler: () => handlerWith(permissions),
      getClass: () => class Controller {},
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  const wsContext = (
    permissions: GroupPermission[],
    client: Record<string, unknown>,
    payload: unknown,
  ) =>
    ({
      getType: () => 'ws',
      getHandler: () => handlerWith(permissions),
      getClass: () => class Gateway {},
      switchToWs: () => ({ getClient: () => client, getData: () => payload }),
    }) as unknown as ExecutionContext;

  const MANAGE = [GroupPermission.MANAGE_CHANNELS];

  describe('over HTTP', () => {
    it('lets unannotated routes through and names the missing permission', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'guardhttp');

      await api(t, 'get', `/groups/${groupId}/roles`, members[0]).expect(200);
      const res = await api(
        t,
        'post',
        `/groups/${groupId}/sections/reorder`,
        members[0],
        { sectionIds: [] },
      ).expect(403);
      expect(res.body).toMatchObject({
        success: false,
        statusCode: 403,
        errorCode: ErrorCodes.GROUP_PERMISSION_DENIED,
        message: 'You lack the required permission: manage_channels',
        path: `/api/groups/${groupId}/sections/reorder`,
      });
    });

    it('accepts a permission granted directly on the membership', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'guarddirect');
      await updateMemberRow(t, groupId, members[0].id, {
        permissions: ['manage_channels'],
      });

      await api(t, 'post', `/groups/${groupId}/sections/reorder`, members[0], {
        sectionIds: [],
      }).expect(201);
    });
  });

  describe('resolving the caller and the group', () => {
    it('allows handlers without required permissions', async () => {
      await expect(guard.canActivate(httpContext(undefined, {}))).resolves.toBe(
        true,
      );
      await expect(guard.canActivate(httpContext([], {}))).resolves.toBe(true);
    });

    it('requires an authenticated user', async () => {
      await expect(
        guard.canActivate(httpContext(MANAGE, { params: {} })),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_AUTHENTICATED });
      await expect(
        guard.canActivate(wsContext(MANAGE, {}, {})),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_AUTHENTICATED });
      const rpc = {
        getType: () => 'rpc',
        getHandler: () => handlerWith(MANAGE),
        getClass: () => class Other {},
      } as unknown as ExecutionContext;
      await expect(guard.canActivate(rpc)).rejects.toMatchObject({
        code: ErrorCodes.NOT_AUTHENTICATED,
      });
    });

    it('reads the group from params, body or query', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'guardsrc');
      const user = { userId: owner.id };

      for (const request of [
        { user, params: { groupId } },
        { user, params: {}, body: { groupId } },
        { user, params: {}, body: {}, query: { groupId } },
      ]) {
        await expect(
          guard.canActivate(httpContext(MANAGE, request)),
        ).resolves.toBe(true);
      }

      await expect(
        guard.canActivate(
          httpContext(MANAGE, {
            user: { userId: members[0].id },
            params: { id: groupId },
          }),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });

    it('derives the group from a channel id', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'guardchan');
      const channel = await createChannel(t, owner, groupId);
      const user = { userId: owner.id };

      await expect(
        guard.canActivate(
          httpContext(MANAGE, { user, params: { channelId: channel.id } }),
        ),
      ).resolves.toBe(true);
      await expect(
        guard.canActivate(
          httpContext(MANAGE, {
            user,
            params: {},
            body: { channelId: channel.id },
          }),
        ),
      ).resolves.toBe(true);
      await expect(
        guard.canActivate(
          httpContext(MANAGE, { user, params: { channelId: randomUUID() } }),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_CONTEXT_MISSING });
      await expect(
        guard.canActivate(httpContext(MANAGE, { user })),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_CONTEXT_MISSING });
    });

    it('reads the caller and the group from a socket event', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'guardws');
      const channel = await createChannel(t, owner, groupId);
      const client = { data: { userId: owner.id } };

      await expect(
        guard.canActivate(wsContext(MANAGE, client, { groupId })),
      ).resolves.toBe(true);
      await expect(
        guard.canActivate(
          wsContext(MANAGE, client, { conversationId: channel.id }),
        ),
      ).resolves.toBe(true);
      await expect(
        guard.canActivate(wsContext(MANAGE, client, { channelId: channel.id })),
      ).resolves.toBe(true);
      await expect(
        guard.canActivate(wsContext(MANAGE, client, undefined)),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_CONTEXT_MISSING });
      await expect(
        guard.canActivate(
          wsContext(
            [GroupPermission.SEND_MESSAGES, GroupPermission.ATTACH_FILES],
            { data: { userId: members[0].id } },
            { groupId },
          ),
        ),
      ).rejects.toMatchObject({
        code: ErrorCodes.GROUP_PERMISSION_DENIED,
        message: 'You lack the required permission: send_messages',
      });
    });
  });

  describe('hasPermission', () => {
    it('checks platform role, group role, direct permissions and custom roles', async () => {
      const { owner, members, groupId } = await setupGroup(t, 4, 'hasperm');
      const [admin, direct, viaRole, plain] = members;
      await updateMemberRow(t, groupId, admin.id, { role: 'admin' as any });
      await updateMemberRow(t, groupId, direct.id, {
        permissions: ['invite_members'],
      });
      await giveRole(t, owner, groupId, viaRole, {
        permissions: ['attach_files'],
      });
      await giveRole(t, owner, groupId, plain, { permissions: [] });
      const outsider = await createUser(t, { role: 'admin' });
      const service = groupsService(t);
      const has = (userId: string, permission: string) =>
        service.hasPermission(groupId, userId, permission);

      expect(await has(owner.id, 'kick_members')).toBe(true);
      expect(await has(admin.id, 'kick_members')).toBe(true);
      expect(await has(direct.id, 'invite_members')).toBe(true);
      expect(await has(direct.id, 'kick_members')).toBe(false);
      expect(await has(viaRole.id, 'attach_files')).toBe(true);
      expect(await has(viaRole.id, 'kick_members')).toBe(false);
      expect(await has(plain.id, 'send_messages')).toBe(false);
      // Platform admins only get every permission inside groups they joined.
      expect(await has(outsider.id, 'send_messages')).toBe(false);
    });
  });

  describe('canUserSeeMember', () => {
    it('hides ghosts from everyone but themselves, platform admins, owners and admins', async () => {
      const { owner, members, groupId } = await setupGroup(t, 3, 'seeghost');
      const [visible, plain, groupAdmin] = members;
      const ghost = await createUser(t, { role: 'admin' });
      const platformAdmin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [ghost.id, platformAdmin.id],
      }).expect(201);
      await updateMemberRow(t, groupId, ghost.id, { isGhost: true });
      await updateMemberRow(t, groupId, groupAdmin.id, {
        role: 'admin' as any,
      });
      const outsider = await createUser(t);
      const service = groupsService(t);
      const sees = (requesterId: string, targetId: string) =>
        service.canUserSeeMember(groupId, requesterId, targetId);

      expect(await sees(plain.id, plain.id)).toBe(true);
      expect(await sees(plain.id, visible.id)).toBe(true);
      expect(await sees(plain.id, outsider.id)).toBe(false);
      expect(await sees(plain.id, ghost.id)).toBe(false);
      expect(await sees(outsider.id, ghost.id)).toBe(false);
      expect(await sees(platformAdmin.id, ghost.id)).toBe(true);
      expect(await sees(owner.id, ghost.id)).toBe(true);
      expect(await sees(groupAdmin.id, ghost.id)).toBe(true);

      // The recorded owner still sees ghosts even if their member row says otherwise.
      await updateMemberRow(t, groupId, owner.id, { role: 'member' as any });
      expect(await sees(owner.id, ghost.id)).toBe(true);
    });
  });
});
