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

export default registerAs('auth', () => {
  const jwtSecret = process.env.JWT_SECRET || DEFAULT_JWT_SECRET;
  return {
    jwtSecret,
    accessExpiration: process.env.JWT_ACCESS_EXPIRATION || '15m',
    refreshSecret: process.env.JWT_REFRESH_SECRET || `${jwtSecret}:refresh`,
    refreshExpiration: process.env.JWT_REFRESH_EXPIRATION || '7d',
    cookieSecret: process.env.COOKIE_SECRET || jwtSecret,
    // Secure cookies need HTTPS (browsers also accept them on http://localhost).
    cookieSecure:
      process.env.COOKIE_SECURE !== undefined
        ? process.env.COOKIE_SECURE === 'true'
        : process.env.NODE_ENV === 'production',
    corsOrigins: parseOrigins(),
  };
});
