import type { Friendship, User } from '@chat-app/database';

/**
 * User columns that must never leave the server, not even to their owner.
 * The HTTP response interceptor strips these keys too, as a backstop.
 */
export const SECRET_USER_FIELDS = [
  'passwordHash',
  'resetPasswordToken',
  'resetPasswordExpiresAt',
  'rememberedDevices',
] as const;

/** Additionally hidden when someone other than the owner sees the user. */
const PRIVATE_USER_FIELDS = ['loggedInDevices'] as const;

type SecretField = (typeof SECRET_USER_FIELDS)[number];
type PrivateField = (typeof PRIVATE_USER_FIELDS)[number];

export type SelfUser = Omit<User, SecretField>;
export type PublicUser = Omit<User, SecretField | PrivateField>;

function omitFields<T extends object>(source: T, fields: readonly string[]): T {
  const copy = { ...source } as Record<string, unknown>;
  for (const field of fields) {
    delete copy[field];
  }
  return copy as T;
}

/** The user as their own sessions may see it (keeps their device list). */
export function toSelfUser(user: User): SelfUser;
export function toSelfUser(user: User | null | undefined): SelfUser | null;
export function toSelfUser(user: User | null | undefined): SelfUser | null {
  return user ? omitFields(user, SECRET_USER_FIELDS) : null;
}

/** The user as anyone else may see it. */
export function toPublicUser(user: User): PublicUser;
export function toPublicUser(user: User | null | undefined): PublicUser | null;
export function toPublicUser(user: User | null | undefined): PublicUser | null {
  return user
    ? omitFields(user, [...SECRET_USER_FIELDS, ...PRIVATE_USER_FIELDS])
    : null;
}

/** A friendship whose embedded requester and addressee are public views. */
export function toPublicFriendship(friendship: Friendship): Friendship {
  const copy = { ...friendship };
  if (copy.requester) {
    copy.requester = toPublicUser(copy.requester) as User;
  }
  if (copy.addressee) {
    copy.addressee = toPublicUser(copy.addressee) as User;
  }
  return copy;
}
