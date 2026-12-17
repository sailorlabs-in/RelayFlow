import { Redis } from 'ioredis';
import { Client } from 'pg';

const adminClient = (): Client =>
  new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_ADMIN_DATABASE || 'postgres',
  });

const quoted = (name: string): string => `"${name.replace(/"/g, '""')}"`;

async function withAdmin(run: (client: Client) => Promise<void>) {
  const client = adminClient();
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

export async function recreateTestDatabase(): Promise<void> {
  const name = quoted(process.env.DB_NAME as string);
  await withAdmin(async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${name}`);
  });
}

/**
 * Builds the schema the way a fresh install needs it: tables from the
 * entities first, then every migration on top. (On boot TypeORM runs
 * migrations before synchronize, and the first migration expects existing
 * tables, so the apps cannot create a database from scratch themselves.)
 * The apps then boot with DB_SYNCHRONIZE=false and find nothing pending.
 */
export async function buildTestSchema(): Promise<void> {
  // Required lazily: datasource.ts reads process.env when it is loaded.
  const { DataSource } = require('typeorm');
  const {
    dbOptions,
  } = require('../../libs/persistence/database/src/lib/datasource');
  const dataSource = new DataSource({
    ...dbOptions,
    synchronize: true,
    migrationsRun: false,
    logging: false,
  });
  await dataSource.initialize();
  try {
    await dataSource.runMigrations({ transaction: 'each' });
  } finally {
    await dataSource.destroy();
  }
}

export async function dropTestDatabase(): Promise<void> {
  const name = quoted(process.env.DB_NAME as string);
  await withAdmin(async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });
}

export async function flushTestRedis(): Promise<void> {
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
