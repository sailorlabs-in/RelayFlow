import { UpdateNote } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { Job, Worker } from 'bullmq';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import {
  closeAllSockets,
  connectSocket,
  sleep,
  waitForEvent,
} from '../utils/socket';
import { createTestApp, QueueNames, type TestApp } from '../utils/test-app';
import { createUser, type TestUser } from '../utils/users';
import { expectError } from '../users/helpers';

describe('Admin: groups, update notes and queues (e2e)', () => {
  let t: TestApp;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t, { prefix: 'cadmin', role: 'admin' });
  });

  afterAll(async () => {
    closeAllSockets();
    await sleep(500);
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  const createGroup = async (owner: TestUser, name: string) =>
    data(
      await api(t, 'post', '/groups', owner, {
        name,
        description: `${name} description`,
      }).expect(201),
    );

  describe('GET /admin/groups', () => {
    it('lists groups with their owner and member count', async () => {
      const owner = await createUser(t, { prefix: 'grpowner' });
      const group = await createGroup(owner, 'Admin Listed Group');

      const res = await api(t, 'get', '/admin/groups', admin).expect(200);

      const listed = (data(res) as Array<Record<string, unknown>>).find(
        (g) => g.id === group.id,
      );
      expect(listed).toEqual({
        id: group.id,
        name: 'Admin Listed Group',
        description: 'Admin Listed Group description',
        createdAt: expect.any(String),
        memberCount: 1,
        owner: {
          id: owner.id,
          email: owner.email,
          username: owner.username,
          displayName: owner.displayName,
        },
      });
    });
  });

  describe('POST /admin/groups/:groupId/members', () => {
    it('adds a user directly and tells every member', async () => {
      const owner = await createUser(t, { prefix: 'grpaddo' });
      const newcomer = await createUser(t, { prefix: 'grpaddn' });
      const group = await createGroup(owner, 'Direct Add Group');
      const ownerSocket = await connectSocket(t, owner);
      const newcomerSocket = await connectSocket(t, newcomer);
      const toOwner = waitForEvent(
        ownerSocket,
        'group.member.added',
        (p) => p.groupId === group.id,
      );
      const toNewcomer = waitForEvent(
        newcomerSocket,
        'group.member.added',
        (p) => p.groupId === group.id,
      );

      const res = await api(
        t,
        'post',
        `/admin/groups/${group.id}/members`,
        admin,
        { userId: newcomer.id },
      ).expect(201);

      expect(data(res)).toMatchObject({
        success: true,
        member: { groupId: group.id, userId: newcomer.id, role: 'member' },
      });
      expect((await toOwner).group).toMatchObject({ id: group.id });
      expect((await toNewcomer).group).toMatchObject({
        id: group.id,
        name: 'Direct Add Group',
      });

      const groups = data(await api(t, 'get', '/admin/groups', admin));
      expect(
        groups.find((g: { id: string }) => g.id === group.id).memberCount,
      ).toBe(2);

      expectError(
        await api(t, 'post', `/admin/groups/${group.id}/members`, admin, {
          userId: newcomer.id,
        }),
        409,
        ErrorCodes.ALREADY_GROUP_MEMBER,
      );
    });

    it('requires a user id and an existing group', async () => {
      const user = await createUser(t, { prefix: 'grpadderr' });

      const missing = await api(
        t,
        'post',
        `/admin/groups/${randomUUID()}/members`,
        admin,
        {},
      );
      expectError(missing, 400, ErrorCodes.FIELD_REQUIRED);
      expect(missing.body.message).toBe('User ID is required');

      expectError(
        await api(t, 'post', `/admin/groups/${randomUUID()}/members`, admin, {
          userId: user.id,
        }),
        404,
        ErrorCodes.GROUP_NOT_FOUND,
      );
    });
  });

  describe('update notes', () => {
    const notes = () => t.dataSource.getRepository(UpdateNote);

    it('validates the title and content', async () => {
      const noTitle = await api(t, 'post', '/admin/update-notes', admin, {
        title: '  ',
        content: 'x',
      });
      expectError(noTitle, 400, ErrorCodes.FIELD_REQUIRED);
      expect(noTitle.body.message).toBe('Title is required');

      const noContent = await api(t, 'post', '/admin/update-notes', admin, {
        title: 'T',
      });
      expectError(noContent, 400, ErrorCodes.FIELD_REQUIRED);
      expect(noContent.body.message).toBe('Content is required');
    });

    it('publishes a note to every connected client', async () => {
      const listener = await createUser(t, { prefix: 'notelisten' });
      const socket = await connectSocket(t, listener);
      const published = waitForEvent(
        socket,
        'platform.update-note.published',
        (n) => n.title === 'Release 2.0',
      );

      const res = await api(t, 'post', '/admin/update-notes', admin, {
        title: '  Release 2.0 ',
        content: '  New things  ',
      }).expect(201);

      const note = data(res).note;
      expect(data(res).success).toBe(true);
      expect(note).toMatchObject({
        title: 'Release 2.0',
        content: 'New things',
        createdBy: admin.id,
      });
      expect(await published).toEqual({
        id: note.id,
        title: 'Release 2.0',
        content: 'New things',
        createdAt: note.createdAt,
      });
      expect(await notes().findOne({ where: { id: note.id } })).toMatchObject({
        title: 'Release 2.0',
      });
    });

    it('lists notes newest first with their author', async () => {
      const first = data(
        await api(t, 'post', '/admin/update-notes', admin, {
          title: 'List A',
          content: 'a',
        }).expect(201),
      ).note;
      const second = data(
        await api(t, 'post', '/admin/update-notes', admin, {
          title: 'List B',
          content: 'b',
        }).expect(201),
      ).note;

      const res = await api(t, 'get', '/admin/update-notes', admin).expect(200);

      const list = data(res) as Array<Record<string, any>>;
      const ids = list.map((n) => n.id);
      expect(ids.indexOf(second.id)).toBeLessThan(ids.indexOf(first.id));
      expect(list.find((n) => n.id === first.id)).toEqual({
        id: first.id,
        title: 'List A',
        content: 'a',
        createdAt: first.createdAt,
        updatedAt: first.updatedAt,
        author: {
          id: admin.id,
          displayName: admin.displayName,
          username: admin.username,
          email: admin.email,
        },
      });
    });

    it('shows a missing author as null', async () => {
      const note = data(
        await api(t, 'post', '/admin/update-notes', admin, {
          title: 'Orphan',
          content: 'o',
        }).expect(201),
      ).note;
      // Simulate a note whose author relation cannot be resolved.
      const find = notes().find.bind(notes());
      jest
        .spyOn(t.dataSource.getRepository(UpdateNote), 'find')
        .mockImplementationOnce(async (options) =>
          (await find(options)).map((n) =>
            n.id === note.id ? { ...n, author: undefined } : n,
          ),
        );

      const list = data(
        await api(t, 'get', '/admin/update-notes', admin).expect(200),
      ) as Array<Record<string, any>>;

      expect(list.find((n) => n.id === note.id)?.author).toBeNull();
    });

    it('edits the title and/or content', async () => {
      const note = data(
        await api(t, 'post', '/admin/update-notes', admin, {
          title: 'Edit me',
          content: 'original',
        }).expect(201),
      ).note;
      const patch = (body: Record<string, unknown>) =>
        api(t, 'patch', `/admin/update-notes/${note.id}`, admin, body);

      expect(
        data(await patch({ title: ' Renamed ' }).expect(200)).note,
      ).toMatchObject({ title: 'Renamed', content: 'original' });
      expect(
        data(await patch({ content: ' rewritten ' }).expect(200)).note,
      ).toMatchObject({ title: 'Renamed', content: 'rewritten' });
      expect(
        data(await patch({ title: 'Both', content: 'changed' }).expect(200)),
      ).toMatchObject({
        success: true,
        note: { title: 'Both', content: 'changed' },
      });

      const empty = await patch({ title: ' ', content: '' });
      expectError(empty, 400, ErrorCodes.FIELD_REQUIRED);
      expect(empty.body.message).toBe(
        'At least one of title or content must be provided',
      );
      expect(await notes().findOne({ where: { id: note.id } })).toMatchObject({
        title: 'Both',
        content: 'changed',
      });
    });

    it('deletes a note', async () => {
      const note = data(
        await api(t, 'post', '/admin/update-notes', admin, {
          title: 'Delete me',
          content: 'bye',
        }).expect(201),
      ).note;

      const res = await api(
        t,
        'delete',
        `/admin/update-notes/${note.id}`,
        admin,
      ).expect(200);

      expect(data(res)).toEqual({ success: true });
      expect(await notes().findOne({ where: { id: note.id } })).toBeNull();
    });

    it('answers 404 for unknown notes', async () => {
      const id = randomUUID();

      expectError(
        await api(t, 'patch', `/admin/update-notes/${id}`, admin, {
          title: 'x',
        }),
        404,
        ErrorCodes.UPDATE_NOTE_NOT_FOUND,
      );
      expectError(
        await api(t, 'delete', `/admin/update-notes/${id}`, admin),
        404,
        ErrorCodes.UPDATE_NOTE_NOT_FOUND,
      );
    });
  });

  describe('notification queue maintenance', () => {
    const queue = () => t.queue(QueueNames.NOTIFICATIONS);

    /** Takes freshly added (LIFO) jobs and finishes them by hand. */
    async function settleJobs(): Promise<{ completed: Job; failed: Job }> {
      const worker = new Worker(QueueNames.NOTIFICATIONS, undefined, {
        connection: queue().opts.connection,
        prefix: queue().opts.prefix,
        autorun: false,
      });
      const token = randomUUID();
      try {
        await queue().add('e2e-complete', {}, { lifo: true, attempts: 1 });
        const toComplete = (await worker.getNextJob(token)) as Job;
        expect(toComplete.name).toBe('e2e-complete');
        await toComplete.moveToCompleted('done', token, false);

        await queue().add('e2e-fail', {}, { lifo: true, attempts: 1 });
        const toFail = (await worker.getNextJob(token)) as Job;
        expect(toFail.name).toBe('e2e-fail');
        await toFail.moveToFailed(new Error('boom'), token, false);
        return { completed: toComplete, failed: toFail };
      } finally {
        await worker.close();
      }
    }

    const exists = async (job: Job) =>
      (await Job.fromId(queue(), job.id as string)) !== undefined;

    it('reports job counts for the notifications queue', async () => {
      const before = data(
        await api(t, 'get', '/admin/queues/stats', admin).expect(200),
      );
      expect(before.queue).toBe(QueueNames.NOTIFICATIONS);
      expect(Object.keys(before.counts).sort()).toEqual(
        [
          'active',
          'completed',
          'delayed',
          'failed',
          'paused',
          'waiting',
        ].sort(),
      );

      await queue().add('e2e-stats', {});

      const after = data(
        await api(t, 'get', '/admin/queues/stats', admin).expect(200),
      );
      expect(after.counts.waiting).toBe(before.counts.waiting + 1);
    });

    it('cleans completed jobs only', async () => {
      const { completed, failed } = await settleJobs();

      const res = await api(t, 'post', '/admin/queues/clean', admin, {
        type: 'completed',
      }).expect(201);

      expect(data(res).purged.completed).toBeGreaterThanOrEqual(1);
      expect(data(res).purged.failed).toBe(0);
      expect(data(res).message).toBe(
        `Cleaned ${data(res).purged.completed} completed and 0 failed jobs from ${QueueNames.NOTIFICATIONS} queue.`,
      );
      expect(await exists(completed)).toBe(false);
      expect(await exists(failed)).toBe(true);
    });

    it('cleans failed jobs only', async () => {
      const { completed, failed } = await settleJobs();

      const res = await api(t, 'post', '/admin/queues/clean', admin, {
        type: 'failed',
      }).expect(201);

      expect(data(res).purged).toEqual({
        completed: 0,
        failed: expect.any(Number),
      });
      expect(data(res).purged.failed).toBeGreaterThanOrEqual(1);
      expect(await exists(failed)).toBe(false);
      expect(await exists(completed)).toBe(true);
    });

    it('cleans both by default, but keeps jobs younger than the grace period', async () => {
      const young = await settleJobs();

      const kept = await api(t, 'post', '/admin/queues/clean', admin, {
        gracePeriodMs: 60 * 60 * 1000,
      }).expect(201);
      expect(data(kept).purged).toEqual({ completed: 0, failed: 0 });
      expect(await exists(young.completed)).toBe(true);
      expect(await exists(young.failed)).toBe(true);

      const res = await api(t, 'post', '/admin/queues/clean', admin).expect(
        201,
      );
      expect(data(res).purged.completed).toBeGreaterThanOrEqual(1);
      expect(data(res).purged.failed).toBeGreaterThanOrEqual(1);
      expect(await exists(young.completed)).toBe(false);
      expect(await exists(young.failed)).toBe(false);
    });

    it('is closed to regular users (the queue dashboard answers first)', async () => {
      const user = await createUser(t, { prefix: 'qnotadmin' });

      const stats = await api(t, 'get', '/admin/queues/stats', user);
      const clean = await api(t, 'post', '/admin/queues/clean', user, {});

      for (const res of [stats, clean]) {
        expect(res.status).toBe(401);
        expect(res.text).toBe('Authentication required');
      }
    });
  });
});
