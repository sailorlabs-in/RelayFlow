import { PRESENCE_DOT_COLORS } from '@chat-app/shared-constants';

/** The user fields the friends screens show; requests carry partial users. */
export interface FriendPerson {
  id?: string;
  username?: string | null;
  displayName?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  avatarThumbnailUrl?: string | null;
}

/** Display name first, then @username, then the email's local part. */
export function primaryName(p: FriendPerson): string {
  if (p.displayName) {
    return p.displayName;
  }
  if (p.username) {
    return `@${p.username}`;
  }
  return (p.email || 'User').split('@')[0];
}

/** The @handle under a display name, when both exist. */
export function handleOf(p: FriendPerson): string | null {
  return p.displayName && p.username ? `@${p.username}` : null;
}

export function initialOf(p: FriendPerson): string {
  return (p.displayName || p.username || p.email || '?')
    .charAt(0)
    .toUpperCase();
}

export function avatarOf(p: FriendPerson): string | undefined {
  return p.avatarThumbnailUrl || p.avatarUrl || undefined;
}

export function matchesQuery(p: FriendPerson, needle: string): boolean {
  if (!needle) {
    return true;
  }
  return [p.username, p.displayName, p.email].some((v) =>
    (v || '').toLowerCase().includes(needle),
  );
}

export type Presence = 'online' | 'away' | 'dnd' | 'offline';

export function toPresence(status: string | undefined): Presence {
  return status === 'online' || status === 'away' || status === 'dnd'
    ? status
    : 'offline';
}

export const PRESENCE_LABEL: Record<Presence, string> = {
  online: 'Online',
  away: 'Away',
  dnd: 'Do not disturb',
  offline: 'Offline',
};

export function presenceColor(p: Presence): string {
  return PRESENCE_DOT_COLORS[p];
}

/** Online first (online, away, dnd), then by name. */
const PRESENCE_RANK: Record<Presence, number> = {
  online: 0,
  away: 1,
  dnd: 2,
  offline: 3,
};

export function byPresenceThenName(
  statusOf: (id: string) => Presence,
): (
  a: FriendPerson & { id: string },
  b: FriendPerson & { id: string },
) => number {
  return (a, b) =>
    PRESENCE_RANK[statusOf(a.id)] - PRESENCE_RANK[statusOf(b.id)] ||
    primaryName(a).localeCompare(primaryName(b));
}
