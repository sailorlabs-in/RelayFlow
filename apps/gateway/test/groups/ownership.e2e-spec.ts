import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { EmailService } from '../../src/app/email/services/email.service';
import { api, data } from '../utils/http';
import { connectSocket, waitForEvent } from '../utils/socket';
import { createTestApp, QueueNames, type TestApp } from '../utils/test-app';
import { createUser, updateUserRow, type TestUser } from '../utils/users';
import {
  closeSocketsAndApp,
  findMemberRow,
  repos,
  setupGroup,
} from './helpers';

describe('Groups: ownership transfer (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await closeSocketsAndApp(t);
  });

  afterEach(() => jest.restoreAllMocks());

  const initiate = (caller: TestUser, groupId: string, newOwnerId: string) =>
    api(t, 'post', `/groups/${groupId}/transfer-ownership`, caller, {
      newOwnerId,
    });

  const accept = (caller: TestUser, token: string) =>
    api(t, 'post', '/groups/transfer-ownership/accept', caller, { token });

  const transferEmail = async (email: string) => {
    const jobs = await t.jobs(
      QueueNames.EMAILS,
      'send-ownership-transfer-email',
    );
    return jobs.find((job) => job.data.email === email);
  };

  describe('POST /groups/:id/transfer-ownership', () => {
    it('stores a 24h request and emails the new owner', async () => {
      const { owner, members, group, groupId } = await setupGroup(t, 1, 'own');
      const [heir] = members;

      const res = await initiate(owner, groupId, heir.id).expect(201);

      expect(data(res)).toEqual({ success: true });
      const transfer = await repos(t).transfers.findOneByOrFail({ groupId });
      expect(transfer).toMatchObject({
        currentOwnerId: owner.id,
        newOwnerId: heir.id,
        token: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      const ttl = transfer.expiresAt.getTime() - Date.now();
      expect(ttl).toBeGreaterThan(23.9 * 3600 * 1000);
      expect((await transferEmail(heir.email))?.data).toEqual({
        email: heir.email,
        displayName: heir.displayName,
        groupName: group.name,
        token: transfer.token,
      });
    });

    it('replaces an earlier pending request', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'ownrep');

      await initiate(owner, groupId, members[0].id).expect(201);
      await initiate(owner, groupId, members[1].id).expect(201);

      const transfers = await repos(t).transfers.findBy({ groupId });
      expect(transfers.map((x) => x.newOwnerId)).toEqual([members[1].id]);
    });

    it('addresses the email by username, then by email, when names are missing', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'ownname');
      const [noDisplay, noNames] = members;
      await updateUserRow(t, noDisplay.id, { displayName: null as any });
      await updateUserRow(t, noNames.id, {
        displayName: null as any,
        username: null as any,
      });

      await initiate(owner, groupId, noDisplay.id).expect(201);
      await initiate(owner, groupId, noNames.id).expect(201);

      expect((await transferEmail(noDisplay.email))?.data.displayName).toBe(
        noDisplay.username,
      );
      expect((await transferEmail(noNames.email))?.data.displayName).toBe(
        noNames.email.split('@')[0],
      );
    });

    it('fails when the email cannot be queued', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'ownq');
      // The queue instance EmailService enqueues on.
      const emailsQueue = (t.app.get(EmailService) as any).emailsQueue;
      jest
        .spyOn(emailsQueue, 'add')
        .mockRejectedValueOnce(new Error('redis down'));

      const res = await initiate(owner, groupId, members[0].id).expect(500);
      expect(res.body.success).toBe(false);
      expect(await transferEmail(members[0].email)).toBeUndefined();
    });

    it('is reserved to the owner', async () => {
      const { members, groupId } = await setupGroup(t, 2, 'ownno');

      const res = await initiate(members[0], groupId, members[1].id).expect(
        403,
      );
      expect(res.body.errorCode).toBe(ErrorCodes.GROUP_OWNER_ONLY);
    });

    it('rejects unknown groups, non-members and the current owner', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'ownbad');
      const outsider = await createUser(t);

      const missing = await initiate(owner, randomUUID(), owner.id).expect(404);
      expect(missing.body.errorCode).toBe(ErrorCodes.GROUP_NOT_FOUND);

      const stranger = await initiate(owner, groupId, outsider.id).expect(404);
      expect(stranger.body.errorCode).toBe(ErrorCodes.GROUP_MEMBER_NOT_FOUND);

      const self = await initiate(owner, groupId, owner.id).expect(400);
      expect(self.body.errorCode).toBe(ErrorCodes.ALREADY_GROUP_OWNER);
    });
  });

  describe('POST /groups/transfer-ownership/accept', () => {
    it('makes the recipient the owner and the old owner a member', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'acc');
      const [heir, bystander] = members;
      await initiate(owner, groupId, heir.id).expect(201);
      const { token } = await repos(t).transfers.findOneByOrFail({ groupId });
      const socket = await connectSocket(t, bystander);
      const updated = waitForEvent(
        socket,
        'group.updated',
        (g) => g.id === groupId && g.ownerId === heir.id,
      );

      const res = await accept(heir, token).expect(201);

      expect(data(res)).toMatchObject({ id: groupId, ownerId: heir.id });
      expect(data(res).members).toHaveLength(3);
      await updated;
      expect((await findMemberRow(t, groupId, heir.id))?.role).toBe('owner');
      expect((await findMemberRow(t, groupId, owner.id))?.role).toBe('member');
      expect(await repos(t).transfers.countBy({ groupId })).toBe(0);
    });

    it('rejects unknown tokens and other users', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'accno');
      await initiate(owner, groupId, members[0].id).expect(201);
      const { token } = await repos(t).transfers.findOneByOrFail({ groupId });

      const unknown = await accept(members[0], 'nope').expect(400);
      expect(unknown.body.errorCode).toBe(ErrorCodes.TRANSFER_INVALID);

      const wrong = await accept(members[1], token).expect(403);
      expect(wrong.body.errorCode).toBe(ErrorCodes.TRANSFER_NOT_RECIPIENT);
      expect(await repos(t).transfers.countBy({ groupId })).toBe(1);
    });

    it('rejects and deletes an expired request', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'accexp');
      await initiate(owner, groupId, members[0].id).expect(201);
      const transfer = await repos(t).transfers.findOneByOrFail({ groupId });
      await repos(t).transfers.update(
        { id: transfer.id },
        { expiresAt: new Date(Date.now() - 1000) },
      );

      const res = await accept(members[0], transfer.token).expect(400);

      expect(res.body.errorCode).toBe(ErrorCodes.TRANSFER_EXPIRED);
      expect(await repos(t).transfers.countBy({ id: transfer.id })).toBe(0);
    });

    it('rejects a request started by someone who is not the owner', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'accpa');
      const admin = await createUser(t, { role: 'admin' });
      // A platform admin may start a transfer for any group...
      await initiate(admin, groupId, members[0].id).expect(201);
      const { token } = await repos(t).transfers.findOneByOrFail({ groupId });

      // ...but it names the admin as the current owner, so it cannot complete.
      const res = await accept(members[0], token).expect(400);
      expect(res.body).toMatchObject({
        errorCode: ErrorCodes.TRANSFER_INVALID,
        message: 'The transfer request is no longer valid',
      });
      expect(
        (await repos(t).groups.findOneByOrFail({ id: groupId })).ownerId,
      ).toBe(owner.id);
    });

    it('still completes when the old owner already left the group', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'accgone');
      const admin = await createUser(t, { role: 'admin' });
      await api(t, 'post', `/groups/${groupId}/members`, owner, {
        userIds: [admin.id],
      }).expect(201);
      await initiate(owner, groupId, members[0].id).expect(201);
      const { token } = await repos(t).transfers.findOneByOrFail({ groupId });
      await api(
        t,
        'delete',
        `/groups/${groupId}/members/${owner.id}`,
        admin,
      ).expect(204);

      const res = await accept(members[0], token).expect(201);

      expect(data(res).ownerId).toBe(members[0].id);
      expect((await findMemberRow(t, groupId, members[0].id))?.role).toBe(
        'owner',
      );
    });

    // KNOWN BUG: acceptOwnershipTransfer never checks that the recipient is
    // still a member. A member removed after the request was sent can still
    // accept it and becomes the owner of a group they are not part of.
    it.failing(
      'refuses a recipient who was removed from the group',
      async () => {
        const { owner, members, groupId } = await setupGroup(t, 1, 'accrm');
        await initiate(owner, groupId, members[0].id).expect(201);
        const { token } = await repos(t).transfers.findOneByOrFail({ groupId });
        await api(
          t,
          'delete',
          `/groups/${groupId}/members/${members[0].id}`,
          owner,
        ).expect(204);

        const res = await accept(members[0], token);

        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(
          (await repos(t).groups.findOneByOrFail({ id: groupId })).ownerId,
        ).toBe(owner.id);
      },
    );
  });
});
