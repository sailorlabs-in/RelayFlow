import { z } from 'zod';

export const environmentSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().default(3000),

  // Application Ports
  GATEWAY_PORT: z.coerce.number().default(4001),
  WORKER_PORT: z.coerce.number().default(4002),
  FRONTEND_PORT: z.coerce.number().default(4000),

  // Database Configurations
  DATABASE_URL: z.string().optional(),
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().default(5432),
  DB_USERNAME: z.string().default('postgres'),
  DB_PASSWORD: z.string().default('postgres'),
  DB_NAME: z.string().default('relayflow'),
  DB_SYNCHRONIZE: z
    .preprocess((val) => val === 'true' || val === true, z.boolean())
    .default(false),
  DB_LOGGING: z
    .preprocess((val) => val === 'true' || val === true, z.boolean())
    .default(false),

  // Redis Configurations
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().optional(),
  // Logical database index (0-15); e2e tests use their own so they never touch dev data
  REDIS_DB: z.coerce.number().int().min(0).default(0),

  // Auth JWT Configurations
  JWT_SECRET: z.string().default('relayflow-super-secret-key-12345'),
  JWT_ACCESS_EXPIRATION: z.string().default('15m'),
  // Session length with "Keep me signed in" checked
  JWT_REFRESH_EXPIRATION: z.string().default('7d'),
  // Session length without it (short-term session)
  JWT_REFRESH_EXPIRATION_SHORT_TERM: z.string().default('12h'),
  JWT_REFRESH_SECRET: z.string().optional(),

  // Cookie-based session (signed httpOnly cookies)
  COOKIE_SECRET: z.string().optional(),
  COOKIE_SECURE: z
    .preprocess(
      (val) =>
        val === undefined || val === ''
          ? undefined
          : val === 'true' || val === true,
      z.boolean(),
    )
    .optional(),
  // SameSite policy for both auth cookies; 'none' needs COOKIE_SECURE=true
  COOKIE_SAME_SITE: z
    .preprocess(
      (val) => (val === '' ? undefined : val),
      z.enum(['lax', 'strict', 'none']),
    )
    .default('lax'),
  // Set only when the web app and API share a parent domain (e.g. .example.com)
  COOKIE_DOMAIN: z.string().optional(),
  // Comma-separated browser origins allowed to call the API with credentials
  CORS_ORIGINS: z.string().optional(),

  // RSA key pair for client-side password encryption (PEM, inline or file path)
  RSA_PRIVATE_KEY: z.string().optional(),
  RSA_PUBLIC_KEY: z.string().optional(),
  RSA_PRIVATE_KEY_PATH: z.string().optional(),
  RSA_PUBLIC_KEY_PATH: z.string().optional(),

  // Throttler / Rate Limiting Configurations
  THROTTLE_TTL: z.coerce.number().default(60),
  THROTTLE_LIMIT: z.coerce.number().default(100),

  // Admin Documentation & BullMQ Dashboard Security
  ADMIN_USERNAME: z.string().default('admin'),
  ADMIN_PASSWORD: z.string().default('admin'),
  SWAGGER_USERNAME: z.string().optional(),
  SWAGGER_PASSWORD: z.string().optional(),
  BULL_BOARD_USERNAME: z.string().default('admin'),
  BULL_BOARD_PASSWORD: z.string().default('admin'),

  // Application Logging
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),

  // Vibe Message Configurations
  VIBE_APP_ID: z.string().optional(),
  VIBE_SECRET_KEY: z.string().optional(),

  // SMTP Configurations
  SMTP_HOST: z.string().default('smtp.zoho.in'),
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_SECURE: z
    .preprocess(
      (val) => val === 'true' || val === true || val === '465' || val === 465,
      z.boolean(),
    )
    .default(true),
  SMTP_USER: z.string().default('service@sailorlabs.in'),
  SMTP_PASS: z.string().default('Z69DGFnj4HRh'),

  // Frontend Configurations
  FRONTEND_URL: z.string().default('http://localhost:4000'),

  // Storage Bucket Configurations
  BUCKET_URL: z.string().default('https://bucket.umangsailor.com'),

  // Optional Frontend Environment Variables (passthrough)
  NEXT_PUBLIC_SOCKET_URL: z.string().optional(),
  NEXT_PUBLIC_API_URL: z.string().optional(),
  NEXT_PUBLIC_VIBE_APP_ID: z.string().optional(),
  NEXT_PUBLIC_VIBE_PUBLIC_KEY: z.string().optional(),
  NEXT_PUBLIC_BUCKET_URL: z.string().optional(),
});

export type Environment = z.infer<typeof environmentSchema>;
