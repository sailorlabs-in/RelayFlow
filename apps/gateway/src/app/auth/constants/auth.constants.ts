export const AUTH_ROUTE = 'auth';

/** Refresh cookie is only sent to /api/auth/* (refresh and logout). */
export const AUTH_REFRESH_COOKIE_PATH = `/api/${AUTH_ROUTE}`;

export const AUTH_COOKIES = {
  ACCESS_TOKEN: 'rf_at',
  REFRESH_TOKEN: 'rf_rt',
} as const;

export const AUTH_TOKEN_TYPE = {
  ACCESS: 'access',
  REFRESH: 'refresh',
} as const;

export const SIGNED_COOKIE_PREFIX = 's:';

export const REFRESH_ROTATION = {
  ROTATED: 'rotated',
  GRACE: 'grace',
  REUSED: 'reused',
  MISSING: 'missing',
} as const;

/** A just-rotated refresh token stays usable this long (parallel tabs). */
export const REFRESH_REUSE_GRACE_MS = 10_000;

export const REFRESH_SESSION_KEY_PREFIX = 'auth:refresh';

/** Atomically rotates the stored refresh hash, detecting reuse. */
export const ROTATE_REFRESH_SCRIPT = `
local current = redis.call('HGET', KEYS[1], 'current')
if not current then return 'missing' end
if current == ARGV[1] then
  redis.call('HSET', KEYS[1], 'current', ARGV[2], 'previous', ARGV[1], 'rotatedAt', ARGV[3])
  redis.call('EXPIRE', KEYS[1], ARGV[5])
  return 'rotated'
end
local previous = redis.call('HGET', KEYS[1], 'previous')
local rotatedAt = tonumber(redis.call('HGET', KEYS[1], 'rotatedAt') or '0')
if previous == ARGV[1] and (tonumber(ARGV[3]) - rotatedAt) <= tonumber(ARGV[4]) then
  return 'grace'
end
return 'reused'
`;

export const INVALID_CREDENTIALS_MESSAGE =
  '❌ Invalid email/username or password';
