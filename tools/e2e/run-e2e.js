#!/usr/bin/env node
/**
 * E2E runner (npm run test:e2e / test:e2e:fast).
 *
 *   node tools/e2e/run-e2e.js [--mode=full|fast] [jest args / spec paths]
 *
 * 1. Loads the test env (real env vars > .env.test > .env.test.example).
 * 2. Runs Jest. Its global setup creates a fresh DB_NAME database
 *    (relayflow-test by default), builds every table from the entities, runs
 *    the migrations and flushes the test Redis DB.
 * 3. Always drops the database and flushes Redis afterwards, also when tests
 *    fail, Jest crashes or the run is interrupted (Ctrl+C). Set
 *    E2E_KEEP_DB=true to keep the database for debugging.
 *
 * Modes: full (default) collects coverage and enforces the 85% thresholds;
 * fast skips coverage.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const { parse } = require('dotenv');
const { Redis } = require('ioredis');
const { Client } = require('pg');

const ROOT = path.resolve(__dirname, '../..');

function loadEnv() {
  for (const file of ['.env.test', '.env.test.example']) {
    const fullPath = path.join(ROOT, file);
    if (!fs.existsSync(fullPath)) {
      continue;
    }
    for (const [key, value] of Object.entries(
      parse(fs.readFileSync(fullPath)),
    )) {
      if (!Object.prototype.hasOwnProperty.call(process.env, key)) {
        process.env[key] = value;
      }
    }
  }
}

function assertSafeTargets() {
  const dbName = process.env.DB_NAME || '';
  if (!/e2e|test/i.test(dbName)) {
    throw new Error(
      `Refusing to use database "${dbName}": its name must contain "e2e" or "test".`,
    );
  }
  if (!(Number(process.env.REDIS_DB) > 0)) {
    throw new Error('REDIS_DB must be a non-zero logical database.');
  }
}

async function dropDatabase() {
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_ADMIN_DATABASE || 'postgres',
  });
  await client.connect();
  try {
    const name = `"${process.env.DB_NAME.replace(/"/g, '""')}"`;
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  } finally {
    await client.end();
  }
}

async function flushRedis() {
  const redis = new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
    password: process.env.REDIS_PASSWORD || undefined,
    db: Number(process.env.REDIS_DB),
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });
  try {
    await redis.connect();
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

async function cleanup() {
  if (process.env.E2E_KEEP_DB === 'true') {
    console.log(
      `\nE2E_KEEP_DB=true: keeping database "${process.env.DB_NAME}".`,
    );
    return;
  }
  console.log(`\nCleaning up: dropping database "${process.env.DB_NAME}"...`);
  try {
    await dropDatabase();
    await flushRedis();
    console.log('Test database dropped.');
  } catch (error) {
    console.error(`Cleanup failed: ${error.message}`);
  }
}

function parseArgs(argv) {
  let mode = process.env.MODE || 'full';
  const jestArgs = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length);
    } else if (arg === '--mode') {
      mode = argv[(i += 1)];
    } else {
      jestArgs.push(arg);
    }
  }
  if (mode !== 'full' && mode !== 'fast') {
    throw new Error(`Invalid --mode "${mode}" (use full or fast).`);
  }
  return { mode, jestArgs };
}

async function main() {
  loadEnv();
  assertSafeTargets();
  const { mode, jestArgs } = parseArgs(process.argv.slice(2));

  console.log(
    `E2E ${mode.toUpperCase()} MODE: database "${process.env.DB_NAME}" on ${process.env.DB_HOST}:${process.env.DB_PORT}, Redis DB ${process.env.REDIS_DB}`,
  );

  const jestBin = require.resolve('jest/bin/jest');
  const args = [
    jestBin,
    '--config',
    path.join(ROOT, 'jest.e2e.config.js'),
    ...(mode === 'full' ? ['--coverage'] : []),
    ...jestArgs,
  ];

  let interrupted = false;
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR || '1' },
  });

  // Ctrl+C reaches Jest through the terminal too; wait for it to stop, then clean up.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      interrupted = true;
      child.kill(signal);
    });
  }

  const exitCode = await new Promise((resolve) => {
    child.on('error', (error) => {
      console.error(`Could not start Jest: ${error.message}`);
      resolve(1);
    });
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });

  await cleanup();
  process.exit(interrupted ? 130 : exitCode);
}

main().catch(async (error) => {
  console.error(error.message);
  process.exit(1);
});
