import { registerAs } from '@nestjs/config';

const DEFAULT_JWT_SECRET = 'relayflow-super-secret-key-12345';

const parseOrigins = (): string[] =>
  (
    process.env.CORS_ORIGINS ||
    process.env.FRONTEND_URL ||
    'http://localhost:4000'
  )
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

export type CookieSameSite = 'lax' | 'strict' | 'none';

const parseSameSite = (): CookieSameSite => {
  const value = (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
  return value === 'strict' || value === 'none' ? value : 'lax';
};

export default registerAs('auth', () => {
  const jwtSecret = process.env.JWT_SECRET || DEFAULT_JWT_SECRET;
  // Secure cookies need HTTPS (browsers also accept them on http://localhost).
  const cookieSecure =
    process.env.COOKIE_SECURE !== undefined && process.env.COOKIE_SECURE !== ''
      ? process.env.COOKIE_SECURE === 'true'
      : process.env.NODE_ENV === 'production';
  const cookieSameSite = parseSameSite();
  if (cookieSameSite === 'none' && !cookieSecure) {
    // Browsers drop SameSite=None cookies that are not Secure.
    throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true');
  }

  return {
    jwtSecret,
    accessExpiration: process.env.JWT_ACCESS_EXPIRATION || '15m',
    refreshSecret: process.env.JWT_REFRESH_SECRET || `${jwtSecret}:refresh`,
    /** Session length with "Keep me signed in". */
    refreshExpiration: process.env.JWT_REFRESH_EXPIRATION || '7d',
    /** Session length without it. */
    refreshExpirationShortTerm:
      process.env.JWT_REFRESH_EXPIRATION_SHORT_TERM || '12h',
    cookieSecret: process.env.COOKIE_SECRET || jwtSecret,
    cookieSecure,
    cookieSameSite,
    cookieDomain: process.env.COOKIE_DOMAIN?.trim() || undefined,
    corsOrigins: parseOrigins(),
  };
});
