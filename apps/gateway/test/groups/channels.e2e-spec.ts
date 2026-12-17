import { ConversationMember, Message } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { randomUUID } from 'crypto';

import { api, data } from '../utils/http';
import {
  connectSocket,
  waitForEvent,
  type ClientSocket,
} from '../utils/socket';
import { createTestApp, type TestApp } from '../utils/test-app';
import { createUser } from '../utils/users';
import {
  assignRoles,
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

describe('Groups: channels (e2e)', () => {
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

  describe('POST /groups/:id/channels', () => {
    it('creates a slugged text channel with every member in it', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'chc');
      const socket = await connectSocket(t, members[0]);
      const created = waitForEvent(
        socket,
        'group.channel.created',
        (p) => p.groupId === groupId,
      );

      const res = await api(t, 'post', `/groups/${groupId}/channels`, owner, {
        name: '  Weekly   Standup ',
      }).expect(201);

      const channel = data(res);
      expect(channel).toMatchObject({
        name: 'weekly-standup',
        type: 'channel',
        groupId,
        layout: 'text',
        allowedRoleIds: [],
        readRoleIds: [],
        writeRoleIds: [],
        hiddenFromUserIds: [],
        hiddenFromRoleIds: [],
        readUserIds: [],
        writeUserIds: [],
        denyWriteRoleIds: [],
        denyWriteUserIds: [],
        isReadOnly: false,
        notificationSetting: 'all',
      });
      expect((await created).channel.id).toBe(channel.id);
      expect(await channelMembers(channel.id)).toEqual(
        [owner.id, members[0].id].sort(),
      );
    });

    it('stores every optional setting', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'chcfull');
      const section = await createSection(t, owner, groupId);
      const role = await createRole(t, owner, groupId);
      const uid = members[0].id;

      const channel = await createChannel(t, owner, groupId, {
        name: 'voice-room',
        layout: 'voice',
        allowedRoleIds: [role.id],
        sectionId: section.id,
        readRoleIds: [role.id],
        writeRoleIds: [role.id],
        hiddenFromUserIds: [uid],
        isReadOnly: true,
        notificationSetting: 'mention',
        hiddenFromRoleIds: ['everyone'],
        readUserIds: [uid],
        writeUserIds: [uid],
        denyWriteRoleIds: [role.id],
        denyWriteUserIds: [uid],
      });

      expect(channel).toMatchObject({
        layout: 'voice',
        sectionId: section.id,
        allowedRoleIds: [role.id],
        readRoleIds: [role.id],
        writeRoleIds: [role.id],
        hiddenFromUserIds: [uid],
        hiddenFromRoleIds: ['everyone'],
        readUserIds: [uid],
        writeUserIds: [uid],
        denyWriteRoleIds: [role.id],
        denyWriteUserIds: [uid],
        isReadOnly: true,
        notificationSetting: 'mention',
      });
    });

    it('rejects a duplicate name in the same group', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'chcdup');
      await createChannel(t, owner, groupId, { name: 'general' });

      const res = await api(t, 'post', `/groups/${groupId}/channels`, owner, {
        name: 'General',
      }).expect(409);
      expect(res.body.errorCode).toBe(ErrorCodes.CHANNEL_ALREADY_EXISTS);
    });

    it('allows manage_channels holders and rejects plain members', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'chcperm');
      await giveRole(t, owner, groupId, members[0], {
        permissions: ['manage_channels'],
      });

      await createChannel(t, members[0], groupId);
      const res = await api(
        t,
        'post',
        `/groups/${groupId}/channels`,
        members[1],
        { name: 'nope' },
      ).expect(403);
      expect(res.body).toMatchObject({
        errorCode: ErrorCodes.GROUP_PERMISSION_DENIED,
        message: 'You lack the required permission: manage_channels',
      });
    });

    it('service: rejects outsiders', async () => {
      const { groupId } = await setupGroup(t, 0, 'chcsvc');
      const outsider = await createUser(t);
      await expect(
        groupsService(t).createChannel(groupId, outsider.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
    });
  });

  describe('PATCH /groups/:id/channels/:channelId', () => {
    it('updates the name and every permission list', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'chu');
      const channel = await createChannel(t, owner, groupId);
      const role = await createRole(t, owner, groupId);
      const uid = members[0].id;
      const socket = await connectSocket(t, members[0]);
      const updated = waitForEvent(
        socket,
        'group.channel.updated',
        (p) => p.channel.id === channel.id,
      );

      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/channels/${channel.id}`,
        owner,
        {
          name: 'Renamed Channel',
          allowedRoleIds: [role.id],
          readRoleIds: [role.id],
          writeRoleIds: [role.id],
          hiddenFromUserIds: [uid],
          isReadOnly: true,
          notificationSetting: 'none',
          hiddenFromRoleIds: [role.id],
          readUserIds: [uid],
          writeUserIds: [uid],
          denyWriteRoleIds: [role.id],
          denyWriteUserIds: [uid],
        },
      ).expect(200);

      expect(data(res)).toMatchObject({
        name: 'renamed-channel',
        allowedRoleIds: [role.id],
        readRoleIds: [role.id],
        writeRoleIds: [role.id],
        hiddenFromUserIds: [uid],
        isReadOnly: true,
        notificationSetting: 'none',
        hiddenFromRoleIds: [role.id],
        readUserIds: [uid],
        writeUserIds: [uid],
        denyWriteRoleIds: [role.id],
        denyWriteUserIds: [uid],
      });
      expect((await updated).channel.name).toBe('renamed-channel');
    });

    it('keeps the other settings when only the name changes', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'chu2');
      const channel = await createChannel(t, owner, groupId, {
        isReadOnly: true,
        readRoleIds: ['everyone'],
      });

      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/channels/${channel.id}`,
        owner,
        { name: 'only-name' },
      ).expect(200);

      expect(data(res)).toMatchObject({
        name: 'only-name',
        isReadOnly: true,
        readRoleIds: ['everyone'],
      });
    });

    it('answers 404 for a channel of another group', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'chu404');
      const other = await setupGroup(t, 0, 'chu404b');
      const foreign = await createChannel(t, other.owner, other.groupId);

      const res = await api(
        t,
        'patch',
        `/groups/${groupId}/channels/${foreign.id}`,
        owner,
        { name: 'steal' },
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.CHANNEL_NOT_FOUND);
    });

    it('service: rejects a missing group, outsiders and members without manage_channels', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'chusvc');
      const channel = await createChannel(t, owner, groupId);
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.updateChannel(randomUUID(), channel.id, owner.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_NOT_FOUND });
      await expect(
        service.updateChannel(groupId, channel.id, outsider.id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.updateChannel(groupId, channel.id, members[0].id, 'x'),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('DELETE /groups/:id/channels/:channelId', () => {
    it('deletes the channel, its messages and memberships', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'chd');
      const channel = await createChannel(t, owner, groupId);
      await t.dataSource.getRepository(Message).save({
        conversationId: channel.id,
        senderId: owner.id,
        content: 'history',
      });
      const socket = await connectSocket(t, members[0]);
      const deleted = waitForEvent(socket, 'group.channel.deleted');

      await api(
        t,
        'delete',
        `/groups/${groupId}/channels/${channel.id}`,
        owner,
      ).expect(204);

      expect(await deleted).toEqual({ groupId, channelId: channel.id });
      expect(await repos(t).channels.countBy({ id: channel.id })).toBe(0);
      expect(
        await t.dataSource
          .getRepository(Message)
          .countBy({ conversationId: channel.id }),
      ).toBe(0);
      expect(await channelMembers(channel.id)).toEqual([]);
    });

    it('answers 404 for an unknown channel', async () => {
      const { owner, groupId } = await setupGroup(t, 0, 'chd404');
      const res = await api(
        t,
        'delete',
        `/groups/${groupId}/channels/${randomUUID()}`,
        owner,
      ).expect(404);
      expect(res.body.errorCode).toBe(ErrorCodes.CHANNEL_NOT_FOUND);
    });

    it('service: rejects a missing group, outsiders and members without manage_channels', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'chdsvc');
      const channel = await createChannel(t, owner, groupId);
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.deleteChannel(randomUUID(), channel.id, owner.id),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_NOT_FOUND });
      await expect(
        service.deleteChannel(groupId, channel.id, outsider.id),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.deleteChannel(groupId, channel.id, members[0].id),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('POST /groups/:id/channels/reorder', () => {
    it('moves channels between sections and sends each member their view', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'chr');
      const section = await createSection(t, owner, groupId);
      const a = await createChannel(t, owner, groupId, { name: 'a' });
      const b = await createChannel(t, owner, groupId, { name: 'b' });
      const hidden = await createChannel(t, owner, groupId, {
        name: 'secret',
        hiddenFromUserIds: [members[0].id],
      });
      const socket = await connectSocket(t, members[0]);
      const reordered = waitForEvent(socket, 'group.channels.reordered');

      const res = await api(
        t,
        'post',
        `/groups/${groupId}/channels/reorder`,
        owner,
        {
          channelOrders: [
            { channelId: b.id, sectionId: section.id, position: 0 },
            { channelId: a.id, sectionId: null, position: 1 },
            { channelId: hidden.id, sectionId: null, position: 2 },
          ],
        },
      ).expect(201);

      expect(
        data(res).map((c: any) => [c.id, c.sectionId, c.position]),
      ).toEqual([
        [b.id, section.id, 0],
        [a.id, null, 1],
        [hidden.id, null, 2],
      ]);
      // The member's own view leaves out the channel hidden from them.
      expect((await reordered).channels.map((c: any) => c.id)).toEqual([
        b.id,
        a.id,
      ]);
    });

    it('service: rejects outsiders and members without manage_channels', async () => {
      const { members, groupId } = await setupGroup(t, 1, 'chrsvc');
      const outsider = await createUser(t);
      const service = groupsService(t);

      await expect(
        service.reorderChannels(groupId, outsider.id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.NOT_GROUP_MEMBER });
      await expect(
        service.reorderChannels(groupId, members[0].id, []),
      ).rejects.toMatchObject({ code: ErrorCodes.GROUP_PERMISSION_DENIED });
    });
  });

  describe('channel visibility (GET /groups/:id/channels and canUserAccessChannel)', () => {
    it('applies user, role, everyone and section rules in priority order', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'vis');
      const [viewer, roleless] = members;
      const top = await createRole(t, owner, groupId, { name: 'Top' });
      const second = await createRole(t, owner, groupId, { name: 'Second' });
      const unused = await createRole(t, owner, groupId, { name: 'Unused' });
      await assignRoles(t, owner, groupId, viewer.id, [second.id, top.id]);
      const lockedSection = await createSection(t, owner, groupId, {
        allowedRoleIds: [unused.id],
      });
      const openSection = await createSection(t, owner, groupId, {
        allowedRoleIds: [top.id],
      });

      const make = (name: string, body: Record<string, unknown>) =>
        createChannel(t, owner, groupId, { name, ...body });
      const v = viewer.id;
      // [channel, visible to viewer, visible to roleless member]
      const cases: [any, boolean, boolean][] = [
        [await make('public', {}), true, true],
        [
          await make('in-open-section', { sectionId: openSection.id }),
          true,
          false,
        ],
        [
          await make('in-locked-section', { sectionId: lockedSection.id }),
          false,
          false,
        ],
        [await make('user-hidden', { hiddenFromUserIds: [v] }), false, true],
        [
          await make('user-read', {
            readUserIds: [v],
            hiddenFromRoleIds: [top.id],
          }),
          true,
          false,
        ],
        [await make('user-write', { writeUserIds: [v] }), true, false],
        // The higher role (Top) decides over Second.
        [
          await make('top-hidden', {
            hiddenFromRoleIds: [top.id],
            readRoleIds: [second.id],
          }),
          false,
          false,
        ],
        [
          await make('top-reads', {
            readRoleIds: [top.id],
            hiddenFromRoleIds: [second.id],
          }),
          true,
          false,
        ],
        [
          await make('second-writes', { writeRoleIds: [second.id] }),
          true,
          false,
        ],
        [
          await make('second-allowed', { allowedRoleIds: [second.id] }),
          true,
          false,
        ],
        [
          await make('everyone-hidden', { hiddenFromRoleIds: ['everyone'] }),
          false,
          false,
        ],
        [
          await make('everyone-allowed', {
            allowedRoleIds: ['everyone', unused.id],
          }),
          true,
          true,
        ],
        [
          await make('everyone-reads', { readRoleIds: ['everyone'] }),
          true,
          true,
        ],
        [
          await make('everyone-writes', { writeRoleIds: ['everyone'] }),
          true,
          true,
        ],
        [
          await make('private-other-role', { readRoleIds: [unused.id] }),
          false,
          false,
        ],
      ];
      const service = groupsService(t);

      const visibleTo = async (user: typeof viewer) => {
        const res = await api(
          t,
          'get',
          `/groups/${groupId}/channels`,
          user,
        ).expect(200);
        return data(res)
          .map((c: any) => c.name)
          .sort();
      };
      const expected = (index: 1 | 2) =>
        cases
          .filter((c) => c[index])
          .map((c) => c[0].name)
          .sort();

      expect(await visibleTo(viewer)).toEqual(expected(1));
      expect(await visibleTo(roleless)).toEqual(expected(2));
      expect(await visibleTo(owner)).toHaveLength(cases.length);

      for (const [channel, forViewer, forRoleless] of cases) {
        expect([
          channel.name,
          await service.canUserAccessChannel(groupId, channel.id, viewer.id),
          await service.canUserAccessChannel(groupId, channel.id, roleless.id),
        ]).toEqual([channel.name, forViewer, forRoleless]);
      }
    });

    it('lets admins and manage_group holders see everything', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'visadm');
      const [admin, manager] = members;
      await updateMemberRow(t, groupId, admin.id, { role: 'admin' as any });
      await giveRole(t, owner, groupId, manager, {
        permissions: ['manage_group'],
      });
      const secret = await createChannel(t, owner, groupId, {
        hiddenFromRoleIds: ['everyone'],
      });
      const service = groupsService(t);

      for (const user of [owner, admin, manager]) {
        const res = await api(
          t,
          'get',
          `/groups/${groupId}/channels`,
          user,
        ).expect(200);
        expect(data(res).map((c: any) => c.id)).toEqual([secret.id]);
        expect(
          await service.canUserAccessChannel(groupId, secret.id, user.id),
        ).toBe(true);
        expect(
          await service.canUserWriteToChannel(groupId, secret.id, user.id),
        ).toBe(true);
      }
    });

    it('denies outsiders and unknown channels', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'visno');
      const channel = await createChannel(t, owner, groupId);
      const outsider = await createUser(t);
      const service = groupsService(t);

      expect(
        await service.canUserAccessChannel(groupId, channel.id, outsider.id),
      ).toBe(false);
      expect(
        await service.canUserAccessChannel(
          groupId,
          randomUUID(),
          members[0].id,
        ),
      ).toBe(false);
      expect(
        await service.canUserWriteToChannel(groupId, channel.id, outsider.id),
      ).toBe(false);
      expect(
        await service.canUserWriteToChannel(
          groupId,
          randomUUID(),
          members[0].id,
        ),
      ).toBe(false);
      const res = await api(
        t,
        'get',
        `/groups/${groupId}/channels`,
        outsider,
      ).expect(200);
      expect(data(res)).toEqual([]);
    });
  });

  describe('canUserWriteToChannel', () => {
    it('applies user, role, everyone and read-only rules in priority order', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'wr');
      const [writer, roleless] = members;
      const top = await createRole(t, owner, groupId, { name: 'Top' });
      const second = await createRole(t, owner, groupId, { name: 'Second' });
      await assignRoles(t, owner, groupId, writer.id, [second.id, top.id]);

      const make = (name: string, body: Record<string, unknown>) =>
        createChannel(t, owner, groupId, { name, ...body });
      const w = writer.id;
      // [channel, writer can write, roleless member can write]
      const cases: [any, boolean, boolean][] = [
        [await make('open', {}), true, true],
        [await make('unreadable', { hiddenFromUserIds: [w] }), false, true],
        [await make('user-denied', { denyWriteUserIds: [w] }), false, true],
        [
          await make('user-allowed', { writeUserIds: [w], isReadOnly: true }),
          true,
          false,
        ],
        [
          await make('top-denied', {
            denyWriteRoleIds: [top.id],
            writeRoleIds: [second.id],
          }),
          false,
          false,
        ],
        [
          await make('top-writes', {
            writeRoleIds: [top.id, 'everyone'],
            denyWriteRoleIds: [second.id],
            isReadOnly: true,
          }),
          true,
          true,
        ],
        [
          await make('everyone-denied', { denyWriteRoleIds: ['everyone'] }),
          false,
          false,
        ],
        [
          await make('everyone-writes', {
            writeRoleIds: ['everyone'],
            isReadOnly: true,
          }),
          true,
          true,
        ],
        [await make('read-only', { isReadOnly: true }), false, false],
      ];
      const service = groupsService(t);

      for (const [channel, forWriter, forRoleless] of cases) {
        expect([
          channel.name,
          await service.canUserWriteToChannel(groupId, channel.id, writer.id),
          await service.canUserWriteToChannel(groupId, channel.id, roleless.id),
        ]).toEqual([channel.name, forWriter, forRoleless]);
      }
    });
  });

  describe('socket access to group channels', () => {
    const exceptionFor = (socket: ClientSocket, pattern: string) =>
      waitForEvent(socket, 'exception', (p) => p?.cause?.pattern === pattern);

    it('lets visible channels be joined and refuses hidden ones', async () => {
      const { owner, members, groupId } = await setupGroup(t, 1, 'sockjoin');
      const open = await createChannel(t, owner, groupId);
      const hidden = await createChannel(t, owner, groupId, {
        hiddenFromUserIds: [members[0].id],
      });
      const socket = await connectSocket(t, members[0]);

      const joined = waitForEvent(
        socket,
        'messages.read',
        (p) => p.conversationId === open.id,
      );
      socket.emit('join.conversation', { conversationId: open.id });
      expect((await joined).readBy).toBe(members[0].id);

      const refused = exceptionFor(socket, 'join.conversation');
      socket.emit('join.conversation', { conversationId: hidden.id });
      expect(await refused).toMatchObject({ status: 'error' });
    });

    it('enforces send_messages, channel write rules and attach_files', async () => {
      const { owner, members, groupId } = await setupGroup(t, 2, 'socksend');
      const [speaker, mute] = members;
      await giveRole(t, owner, groupId, speaker, {
        permissions: ['send_messages'],
      });
      const open = await createChannel(t, owner, groupId);
      const readOnly = await createChannel(t, owner, groupId, {
        isReadOnly: true,
      });
      const hidden = await createChannel(t, owner, groupId, {
        hiddenFromUserIds: [speaker.id],
      });
      const speakerSocket = await connectSocket(t, speaker);
      const muteSocket = await connectSocket(t, mute);

      const delivered = waitForEvent(
        speakerSocket,
        'message.new',
        (m) => m.conversationId === open.id,
      );
      speakerSocket.emit('send.message', {
        conversationId: open.id,
        content: 'hello group',
      });
      expect((await delivered).content).toBe('hello group');

      for (const conversationId of [readOnly.id, hidden.id]) {
        const refused = exceptionFor(speakerSocket, 'send.message');
        speakerSocket.emit('send.message', { conversationId, content: 'x' });
        await refused;
      }

      const noAttach = exceptionFor(speakerSocket, 'send.message');
      speakerSocket.emit('send.message', {
        conversationId: open.id,
        content: 'file',
        media: [
          {
            name: 'a.png',
            url: 'http://bucket.e2e.invalid/a.png',
            type: 'image/png',
            size: 1,
          },
        ],
      });
      await noAttach;

      const noSend = exceptionFor(muteSocket, 'send.message');
      muteSocket.emit('send.message', {
        conversationId: open.id,
        content: 'x',
      });
      await noSend;

      const stored = await t.dataSource
        .getRepository(Message)
        .find({ where: { conversationId: open.id } });
      expect(stored.map((m) => m.content)).toEqual(['hello group']);
    });
  });
});
