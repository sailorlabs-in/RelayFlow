import * as fs from 'fs';
import * as path from 'path';

import { parse } from 'dotenv';

const ROOT = path.resolve(__dirname, '../..');

/**
 * Loads the e2e environment into process.env: real env vars first, then the
 * local .env.test, then the committed .env.test.example. Runs before any app
 * module is imported (Jest setupFiles), because some of them read
 * process.env at import time.
 */
export function loadE2eEnv(): void {
  for (const file of ['.env.test', '.env.test.example']) {
    const fullPath = path.join(ROOT, file);
    if (!fs.existsSync(fullPath)) {
      continue;
    }
    const values = parse(fs.readFileSync(fullPath));
    for (const [key, value] of Object.entries(values)) {
      if (!Object.prototype.hasOwnProperty.call(process.env, key)) {
        process.env[key] = value;
      }
    }
  }
}

/** Guards the destructive setup steps against pointing at real data. */
export function assertSafeTestTargets(): void {
  const dbName = process.env.DB_NAME ?? '';
  if (!/e2e|test/i.test(dbName)) {
    throw new Error(
      `Refusing to run e2e tests against database "${dbName}": its name must contain "e2e" or "test".`,
    );
  }
  if (process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL must be empty for e2e tests; set DB_HOST/DB_NAME instead.',
    );
  }
  const redisDb = Number(process.env.REDIS_DB ?? '0');
  if (!Number.isInteger(redisDb) || redisDb <= 0) {
    throw new Error(
      'REDIS_DB must be a non-zero logical database for e2e tests (it is flushed).',
    );
  }
}

loadE2eEnv();
