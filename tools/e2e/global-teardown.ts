import { assertSafeTestTargets, loadE2eEnv } from './load-env';
import { dropTestDatabase, flushTestRedis } from './test-infra';

/** Drops the run's database unless E2E_KEEP_DB=true (handy when debugging). */
export default async function globalTeardown(): Promise<void> {
  loadE2eEnv();
  assertSafeTestTargets();
  if (process.env.E2E_KEEP_DB === 'true') {
    return;
  }
  await dropTestDatabase();
  await flushTestRedis();
}
