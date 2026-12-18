import {
  Conversation,
  Group,
  GroupInvite,
  GroupMember,
  GroupOwnershipTransfer,
  GroupRole,
  GroupSection,
} from '@chat-app/database';

import { GroupsService } from '../../src/app/groups/services/groups.service';
import { api, data } from '../utils/http';
import { closeAllSockets, sleep } from '../utils/socket';
import type { TestApp } from '../utils/test-app';
import { createUser, type TestUser } from '../utils/users';

/** The running app's GroupsService, for paths no HTTP route reaches. */
export const groupsService = (t: TestApp): GroupsService =>
  t.app.get(GroupsService);

export const repos = (t: TestApp) => ({
  groups: t.dataSource.getRepository(Group),
  members: t.dataSource.getRepository(GroupMember),
  roles: t.dataSource.getRepository(GroupRole),
  sections: t.dataSource.getRepository(GroupSection),
  channels: t.dataSource.getRepository(Conversation),
  invites: t.dataSource.getRepository(GroupInvite),
  transfers: t.dataSource.getRepository(GroupOwnershipTransfer),
});

/** Creates a group through the API, owned by `owner`, with `members` added. */
export async function createGroup(
  t: TestApp,
  owner: TestUser,
  members: TestUser[] = [],
  body: Record<string, unknown> = {},
) {
  const res = await api(t, 'post', '/groups', owner, {
    name: `Group ${Date.now().toString(36)}`,
    memberUserIds: members.map((m) => m.id),
    ...body,
  }).expect(201);
  return data(res);
}

/** An owner plus `count` plain members, all in a fresh group. */
export async function setupGroup(t: TestApp, count = 1, prefix = 'grp') {
  const owner = await createUser(t, { prefix: `${prefix}owner` });
  const members: TestUser[] = [];
  for (let i = 0; i < count; i += 1) {
    members.push(await createUser(t, { prefix: `${prefix}m${i}` }));
  }
  const group = await createGroup(t, owner, members);
  return { owner, members, group, groupId: group.id as string };
}

/** Writes a group membership row directly (role, permissions, ghost...). */
export async function updateMemberRow(
  t: TestApp,
  groupId: string,
  userId: string,
  changes: Partial<GroupMember>,
): Promise<void> {
  await repos(t).members.update({ groupId, userId }, changes as never);
}

export const findMemberRow = (t: TestApp, groupId: string, userId: string) =>
  repos(t).members.findOne({ where: { groupId, userId } });

export async function createRole(
  t: TestApp,
  caller: TestUser,
  groupId: string,
  body: Record<string, unknown> = {},
) {
  const res = await api(t, 'post', `/groups/${groupId}/roles`, caller, {
    name: `role-${Date.now().toString(36)}`,
    ...body,
  }).expect(201);
  return data(res);
}

export async function assignRoles(
  t: TestApp,
  caller: TestUser,
  groupId: string,
  userId: string,
  roleIds: string[],
) {
  const res = await api(
    t,
    'post',
    `/groups/${groupId}/members/${userId}/roles`,
    caller,
    { roleIds },
  ).expect(201);
  return data(res);
}

/** Creates a role and gives it to `member` (both as the group owner). */
export async function giveRole(
  t: TestApp,
  owner: TestUser,
  groupId: string,
  member: TestUser,
  body: Record<string, unknown>,
) {
  const role = await createRole(t, owner, groupId, body);
  const current = (await findMemberRow(t, groupId, member.id))?.roleIds ?? [];
  await assignRoles(t, owner, groupId, member.id, [...current, role.id]);
  return role;
}

let channelCounter = 0;
export async function createChannel(
  t: TestApp,
  caller: TestUser,
  groupId: string,
  body: Record<string, unknown> = {},
) {
  channelCounter += 1;
  const res = await api(t, 'post', `/groups/${groupId}/channels`, caller, {
    name: `chan-${channelCounter}-${Date.now().toString(36)}`,
    ...body,
  }).expect(201);
  return data(res);
}

export async function createSection(
  t: TestApp,
  caller: TestUser,
  groupId: string,
  body: Record<string, unknown> = {},
) {
  const res = await api(t, 'post', `/groups/${groupId}/sections`, caller, {
    name: `Section ${Date.now().toString(36)}`,
    ...body,
  }).expect(201);
  return data(res);
}

export async function createInvite(
  t: TestApp,
  caller: TestUser,
  groupId: string,
  expiresIn?: string,
) {
  const res = await api(
    t,
    'post',
    `/groups/${groupId}/invites`,
    caller,
    expiresIn === undefined ? {} : { expiresIn },
  ).expect(201);
  return data(res);
}

export const memberIds = (group: { members: { userId: string }[] }) =>
  group.members.map((m) => m.userId).sort();

/**
 * Closes every test socket, lets the gateway's disconnect handlers finish
 * their Redis writes, then closes the app (closing both at once races the
 * handlers against the Redis QUIT).
 */
export async function closeSocketsAndApp(t: TestApp): Promise<void> {
  closeAllSockets();
  await sleep(600);
  await t.close();
}
