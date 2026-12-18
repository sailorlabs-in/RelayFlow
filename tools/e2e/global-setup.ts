import { assertSafeTestTargets, loadE2eEnv } from './load-env';
import {
  buildTestSchema,
  flushTestRedis,
  recreateTestDatabase,
} from './test-infra';

/** Fresh database and Redis DB for every run. */
export default async function globalSetup(): Promise<void> {
  loadE2eEnv();
  assertSafeTestTargets();
  const name = process.env.DB_NAME;
  console.log(`\nCreating fresh test database "${name}"...`);
  await recreateTestDatabase();
  console.log('Creating tables and running migrations...');
  await buildTestSchema();
  await flushTestRedis();
  console.log('Running E2E tests...');
}
