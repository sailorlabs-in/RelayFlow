/**
 * Short-lived cache for read-heavy GET endpoints.
 *
 * - Only calls made through `cachedGet` (see ApiRequest.ts) are cached; every
 *   other request is untouched.
 * - Identical GETs that overlap share one request instead of racing.
 * - Entries are dropped when the data they hold can have changed:
 *   a successful mutation clears its API domain, socket events clear the
 *   domain they describe, and session changes clear everything.
 */

export const API_CACHE_TTL_MS = 60_000;

interface CacheEntry {
  expiresAt: number;
  promise: Promise<unknown>;
}

const entries = new Map<string, CacheEntry>();

/** "/users/friends?x=1" -> "/users/friends" (query is part of the key, not the path). */
const pathOf = (key: string): string => key.split('?')[0];

export function readCache<T>(key: string): Promise<T> | undefined {
  const entry = entries.get(key);
  if (!entry) {
    return undefined;
  }
  if (entry.expiresAt <= Date.now()) {
    entries.delete(key);
    return undefined;
  }
  return entry.promise as Promise<T>;
}

export function writeCache<T>(
  key: string,
  promise: Promise<T>,
  ttlMs: number,
): Promise<T> {
  const entry: CacheEntry = { expiresAt: Date.now() + ttlMs, promise };
  entries.set(key, entry);
  // Failed requests are never served from cache.
  promise.catch(() => {
    if (entries.get(key) === entry) {
      entries.delete(key);
    }
  });
  return promise;
}

/** Drops every entry whose path starts with one of the prefixes. */
export function invalidateApiCache(...prefixes: string[]): void {
  for (const key of [...entries.keys()]) {
    const path = pathOf(key);
    if (prefixes.some((prefix) => path.startsWith(prefix))) {
      entries.delete(key);
    }
  }
}

export function clearApiCache(): void {
  entries.clear();
}

/**
 * After a successful POST/PATCH/PUT/DELETE: drop cached reads of the same API
 * domain ("/groups/1/roles" -> everything under "/groups"). Auth calls change
 * who is signed in, so they clear the whole cache.
 */
export function invalidateForMutation(url: string): void {
  const path = pathOf(
    url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/api/, ''),
  );
  const domain = path.split('/').filter(Boolean)[0];
  if (!domain || domain === 'auth') {
    clearApiCache();
    return;
  }
  invalidateApiCache(`/${domain}`);
}

/** Socket event prefix -> cached API paths it makes stale. */
const SOCKET_EVENT_INVALIDATIONS: Array<[RegExp, string[]]> = [
  [/^friend\./, ['/users/friends', '/chat/conversations']],
  [/^group\./, ['/groups']],
  [/^(message|messages|conversation)\./, ['/chat/conversations']],
  // Profile changes (name, avatar, role); presence-only events are left alone.
  [/^user\.(self\.updated|role\.updated|profile|updated)/, ['/users/']],
  [/^platform\.update-note/, ['/users/update-notes']],
];

export function invalidateForSocketEvent(event: string): void {
  for (const [pattern, prefixes] of SOCKET_EVENT_INVALIDATIONS) {
    if (pattern.test(event)) {
      invalidateApiCache(...prefixes);
    }
  }
}
