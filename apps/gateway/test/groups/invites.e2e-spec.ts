import { ConversationMember } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { connectSocket, waitForEvent } from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';
import {
  closeSocketsAndApp,
  createChannel,
  createInvite,
  findMemberRow,
  giveRole,
  repos,
  setupGroup,
} from './helpers';

const HOUR = 3600 * 1000;

describe('Groups: invite links (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await closeSocketsAndApp(t);
  });

  const expiresInMs = (invite: { expiresAt: string | null }) =>
    invite.expiresAt ? new Date(invite.expiresAt).getTime() - Date.now() : null;

  describe('POST /groups/:id/invites', () => {
    it('creates a never-expiring link by default', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invc');

      const invite = await createInvite(t, owner, groupId);

      expect(invite).toMatchObject({
        groupId,
        createdBy: owner.id,
        token: expect.stringMatching(/^[0-9a-f]{16}$/),
      });
      expect(invite.expiresAt ?? null).toBeNull();
    });

    it('understands hours, days and plain seconds', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invexp');

      const hours = expiresInMs(await createInvite(t, owner, groupId, '2h'));
      const days = expiresInMs(await createInvite(t, owner, groupId, '1d'));
      const seconds = expiresInMs(await createInvite(t, owner, groupId, '600'));

      expect(hours).toBeGreaterThan(2 * HOUR - 60000);
      expect(hours).toBeLessThanOrEqual(2 * HOUR);
      expect(days).toBeGreaterThan(24 * HOUR - 60000);
      expect(seconds).toBeGreaterThan(540 * 1000);
      expect(seconds).toBeLessThanOrEqual(600 * 1000);
    });

    it('ignores values that are not a positive number', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invbad');

      for (const value of ['never', '0', 'soon']) {
        const invite = await createInvite(t, owner, groupId, value);
        expect(invite.expiresAt ?? null).toBeNull();
      }
    });

    it('expires immediately for an unknown unit', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invunit');

      const invite = await createInvite(t, owner, groupId, '3w');

      expect(expiresInMs(invite)).toBeLessThanOrEqual(0);
      const res = await api(
        t,
        'get',
        `/groups/invite/resolve/${invite.token}`,
        owner,
      ).expect(400);
      expect(res.body.errorCode).toBe(ErrorCodes.INVITE_INVALID);
    });

    it('needs invite_members', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'invperm');
      await giveRole(t, owner, groupId, members[0], {
        permissions: ['invite_members'],
      });

      await createInvite(t, members[0], groupId);
      const res = await api(
        t,
        'post',
        `/groups/${groupId}/invites`,
        members[1],
        {},
      ).expect(403);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_PERMISSION_DENIED);
    });

    it('rejects outsiders and unknown groups', async () => {
      const { groupId } = await setupGroup(t, 0, 'invno');
      const outsider = await createUser(t);

      const denied = await api(
        t,
        'post',
        `/groups/${groupId}/invites`,
        outsider,
        {},
      ).expect(403);
      expect(denied.body.errorCode).toBe(ErrorCodes.NOT_GROUP_MEMBER);

      const missing = await api(
        t,
        'post',
        `/groups/${randomUUID()}/invites`,
        outsider,
        {},
      ).expect(404);
      expect(missing.body.errorCode).toBe(ErrorCodes.GROUP_NOT_FOUND);
    });
  });

  describe('GET /groups/:id/invites', () => {
    it('lists the links newest first for members who can invite', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invl');
      const first = await createInvite(t, owner, groupId);
      const second = await createInvite(t, owner, groupId, '1h');

      const res = await api(
        t,
        'get',
        `/groups/${groupId}/invites`,
        owner,
      ).expect(200);
      expect(data(res).map((i: any) => i.id)).toEqual([second.id, first.id]);
    });

    it('rejects members without invite_members and outsiders', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'invlno');
      const outsider = await createUser(t);

      const plain = await api(
        t,
        'get',
        `/groups/${groupId}/invites`,
        members[0],
      ).expect(403);
      expect(plain.body.errorCode).toBe(ErrorCodes.GROUP_PERMISSION_DENIED);

      const stranger = await api(
        t,
        'get',
        `/groups/${groupId}/invites`,
        outsider,
      ).expect(403);
      expect(stranger.body.errorCode).toBe(ErrorCodes.NOT_GROUP_MEMBER);
    });
  });

  describe('DELETE /groups/:id/invites/:inviteId', () => {
    it('lets the creator and the owner revoke links', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'invd');
      await giveRole(t, owner, groupId, members[0], {
        permissions: ['invite_members'],
      });
      const mine = await createInvite(t, members[0], groupId);
      const another = await createInvite(t, members[0], groupId);

      await api(
        t,
        'delete',
        `/groups/${groupId}/invites/${mine.id}`,
        members[0],
      ).expect(204);
      await api(
        t,
        'delete',
        `/groups/${groupId}/invites/${another.id}`,
        owner,
      ).expect(204);

      expect(await repos(t).invites.countBy({ groupId })).toBe(0);
    });

    it('stops other members from revoking a link they did not create', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'invdno');
      await giveRole(t, owner, groupId, members[0], {
        permissions: ['invite_members'],
      });
      const invite = await createInvite(t, owner, groupId);

      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/invites/${invite.id}`,
        members[0],
      ).expect(403);
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_OWNER_ONLY);
      expect(await repos(t).invites.countBy({ id: invite.id })).toBe(1);
    });

    it('rejects outsiders but lets a platform admin revoke any link', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invdadm');
      const invite = await createInvite(t, owner, groupId);
      const outsider = await createUser(t);
      const admin = await createUser(t, { role: 'admin' });

      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/invites/${invite.id}`,
        outsider,
      ).expect(403);
      expect(res.body.errorCode).toBe(ErrorCodes.NOT_GROUP_MEMBER);

      await api(
        t,
        'delete',
        `/groups/${groupId}/invites/${invite.id}`,
        admin,
      ).expect(204);
    });

    it('answers 404 for an unknown link', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invd404');
      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/invites/${randomUUID()}`,
        owner,
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.INVITE_NOT_FOUND);
    });
  });

  describe('resolving and accepting links', () => {
    it('resolves a link to its group', async () => {
      const { owner, group, groupId } = await setupGroup(t, 0, 'invr');
      const invite = await createInvite(t, owner, groupId, '1h');
      const visitor = await createUser(t);

      const res = await api(
        t,
        'get',
        `/groups/invite/resolve/${invite.token}`,
        visitor,
      ).expect(200);
      expect(data(res)).toMatchObject({ id: groupId, name: group.name });
    });

    it('rejects unknown and expired links', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'invrbad');
      const invite = await createInvite(t, owner, groupId, '1h');
      await repos(t).invites.update(
        { id: invite.id },
        { expiresAt: new Date(Date.now() - 1000) },
      );

      for (const token of ['ffffffffffffffff', invite.token]) {
        const res = await api(
          t,
          'get',
          `/groups/invite/resolve/${token}`,
          owner,
        ).expect(400);
        expect(res.body.errorCode).toBe(ErrorCodes.INVITE_INVALID);
      }
      const accept = await api(
        t,
        'post',
        `/groups/invite/accept/${invite.token}`,
        owner,
      ).expect(400);
      expect(accept.body.errorCode).toBe(ErrorCodes.INVITE_INVALID);
    });

    it('adds the visitor to the group and its channels and tells the members', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'inva');
      const general = await createChannel(t, owner, groupId);
      const random = await createChannel(t, owner, groupId);
      const invite = await createInvite(t, owner, groupId);
      const visitor = await createUser(t);
      // Already in one channel (e.g. a leftover row): no duplicate.
      await t.dataSource
        .getRepository(ConversationMember)
        .save({ conversationId: random.id, userId: visitor.id });
      const socket = await connectSocket(t, owner);
      const added = waitForEvent(
        socket,
        'group.member.added',
        (p) => p.groupId === groupId,
      );

      const res = await api(
        t,
        'post',
        `/groups/invite/accept/${invite.token}`,
        visitor,
      ).expect(201);

      expect(data(res).id).toBe(groupId);
      expect((await findMemberRow(t, groupId, visitor.id))?.role).toBe(
        'member',
      );
      expect((await added).group.members.map((m: any) => m.userId)).toContain(
        visitor.id,
      );
      for (const channel of [general, random]) {
        expect(
          await t.dataSource
            .getRepository(ConversationMember)
            .countBy({ conversationId: channel.id, userId: visitor.id }),
        ).toBe(1);
      }

      // Accepting again is a no-op.
      await api(
        t,
        'post',
        `/groups/invite/accept/${invite.token}`,
        visitor,
      ).expect(201);
      expect(await repos(t).members.countBy({ groupId })).toBe(2);
    });
  });
});
