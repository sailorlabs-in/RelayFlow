import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser, findUserRow, type TestUser } from '../utils/users';
import { deleteUserRowKeepCache, expectError } from './helpers';

describe('Users: update notes (e2e)', () => {
  let t: TestApp;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t, { prefix: 'unadmin', role: 'admin' });
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(() => {
    // The controller logs every unseen / mark-seen call.
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  const publish = async (title: string) =>
    data(
      await api(t, 'post', '/admin/update-notes', admin, {
        title,
        content: `${title} content`,
      }).expect(201),
    ).note;

  const unseen = async (user: TestUser) =>
    data(await api(t, 'get', '/users/update-notes/unseen', user).expect(200));

  const markSeen = (user: TestUser, noteId: string) =>
    api(t, 'post', `/users/update-notes/${noteId}/mark-seen`, user);

  it('shows the latest note to someone who has never seen one', async () => {
    const user = await createUser(t, { prefix: 'unnew' });
    await publish('Older note');
    const latest = await publish('Latest note');

    expect(await unseen(user)).toEqual([
      {
        id: latest.id,
        title: 'Latest note',
        content: 'Latest note content',
        createdAt: latest.createdAt,
        updatedAt: latest.updatedAt,
      },
    ]);
  });

  it('marks a note as seen, then shows only newer notes, newest first', async () => {
    const user = await createUser(t, { prefix: 'unseen' });
    const seen = await publish('Seen note');

    const res = await markSeen(user, seen.id).expect(201);
    expect(data(res)).toEqual({ success: true });
    expect((await findUserRow(t, user.id))?.lastSeenUpdateNoteId).toBe(seen.id);
    expect(await unseen(user)).toEqual([]);

    const second = await publish('Second note');
    const third = await publish('Third note');
    expect((await unseen(user)).map((n: { id: string }) => n.id)).toEqual([
      third.id,
      second.id,
    ]);
  });

  it('falls back to the latest note when the last seen one was deleted', async () => {
    const user = await createUser(t, { prefix: 'undel' });
    const seen = await publish('Soon deleted');
    await markSeen(user, seen.id).expect(201);
    const latest = await publish('After deletion');
    await api(t, 'delete', `/admin/update-notes/${seen.id}`, admin).expect(200);

    expect((await unseen(user)).map((n: { id: string }) => n.id)).toEqual([
      latest.id,
    ]);
  });

  it('answers 404 when marking an unknown note', async () => {
    const user = await createUser(t, { prefix: 'un404' });

    expectError(
      await markSeen(user, randomUUID()),
      404,
      ErrorCodes.UPDATE_NOTE_NOT_FOUND,
    );
    expect((await findUserRow(t, user.id))?.lastSeenUpdateNoteId).toBeNull();
  });

  it('returns an empty list when the account row is gone', async () => {
    const user = await createUser(t, { prefix: 'ungone' });
    // The session check reads the cached profile; the note query the DB.
    await api(t, 'get', '/users/me', user).expect(200);
    await deleteUserRowKeepCache(t, user.id);

    expect(await unseen(user)).toEqual([]);
  });

  it('lists the whole history, newest first', async () => {
    const user = await createUser(t, { prefix: 'unall' });
    const a = await publish('History A');
    const b = await publish('History B');

    const res = await api(t, 'get', '/users/update-notes/all', user).expect(
      200,
    );

    const notes = data(res) as Array<Record<string, unknown>>;
    const order = notes.map((n) => n.id);
    expect(order.indexOf(b.id)).toBeLessThan(order.indexOf(a.id));
    expect(notes.find((n) => n.id === a.id)).toEqual({
      id: a.id,
      title: 'History A',
      content: 'History A content',
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    });
    const times = notes.map((n) => new Date(n.createdAt as string).getTime());
    expect(times).toEqual([...times].sort((x, y) => y - x));
  });

  it('requires a session', async () => {
    for (const path of [
      '/users/update-notes/unseen',
      '/users/update-notes/all',
    ]) {
      expectError(await api(t, 'get', path), 401, ErrorCodes.NOT_AUTHENTICATED);
    }
  });
});
