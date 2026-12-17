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
  await recreateTestDatabase();
  await buildTestSchema();
  await flushTestRedis();
}
