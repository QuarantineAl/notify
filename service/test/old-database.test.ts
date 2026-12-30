import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectionOptions } from '../src/db/database.js';
import { createDatabase, type TestDatabase } from './support/harness.js';

const MIGRATIONS = fileURLToPath(new URL('../drizzle', import.meta.url));
// 0000 to 0003.
const MIGRATIONS_OF_0_5_0 = 4;

describe('a database that 0.5.0 has used', () => {
  let oldMigrations: string;
  let database: TestDatabase;
  let client: pg.Client;

  beforeAll(async () => {
    oldMigrations = await mkdtemp(join(tmpdir(), 'notify-0.5.0-'));
    await cp(MIGRATIONS, oldMigrations, { recursive: true });
    const journal = join(oldMigrations, 'meta/_journal.json');
    const { entries, ...rest } = JSON.parse(await readFile(journal, 'utf8'));
    await writeFile(journal, JSON.stringify({ ...rest, entries: entries.slice(0, MIGRATIONS_OF_0_5_0) }));
  });

  afterAll(async () => {
    await rm(oldMigrations, { recursive: true, force: true });
  });

  beforeEach(async () => {
    database = await createDatabase();
    client = new pg.Client(connectionOptions(database.config));
    await client.connect();
    await migrate(drizzle(client), { migrationsFolder: oldMigrations });
    await client.query(
      `insert into push_settings (token_sealed, key_mark, changed_at) values ('sealed', 'mark', now())`,
    );
    const boss = new PgBoss({ ...connectionOptions(database.config), supervise: false, schedule: false } as object);
    await boss.start();
    await boss.createQueue('fan-out', { retryLimit: 8 });
    await boss.stop({ graceful: false });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await client?.end();
    await database?.drop();
  });

  // Every column and every row, pg-boss's and the list of migrations too.
  async function everything(): Promise<Record<string, unknown>> {
    const columns = await client.query(
      `select table_schema, table_name, column_name, data_type, is_nullable from information_schema.columns
       where table_schema in ('public', 'pgboss', 'drizzle') order by 1, 2, 3`,
    );
    const found: Record<string, unknown> = { columns: columns.rows };
    for (const table of new Set(columns.rows.map((row) => `"${row.table_schema}"."${row.table_name}"`))) {
      found[table] = (await client.query(`select t::text as row from ${table} t order by 1`)).rows;
    }
    return found;
  }

  // The whole program, as the container starts it. What it throws here ends
  // the process with an error code.
  async function start(): Promise<unknown> {
    const { host, port, database: name, user, password } = database.config;
    const settings = {
      NODE_ENV: 'production',
      ROLE: 'api',
      PORT: '38461',
      DATABASE_HOST: host,
      DATABASE_PORT: String(port),
      DATABASE_NAME: name,
      DATABASE_USER: user,
      DATABASE_PASSWORD: password,
      OIDC_ISSUER: 'http://127.0.0.1:1',
      OIDC_CLIENT_ID: 'notify',
      OIDC_CLIENT_SECRET: 'fake',
      OIDC_PROJECT_ID: '1',
    };
    for (const [key, value] of Object.entries(settings)) vi.stubEnv(key, value);
    vi.resetModules();
    return import('../src/main.js').then(
      () => null,
      (error: unknown) => error,
    );
  }

  it.each([
    ['with an app', `insert into apps (app) values ('wishora')`],
    ['without an app', 'select 1'],
  ])('stops the start with what to do, and changes nothing: %s', async (_what, fill) => {
    await client.query(fill);
    const before = await everything();
    expect(Object.keys(before)).toEqual(expect.arrayContaining(['"public"."push_settings"', '"pgboss"."queue"']));

    const error = await start();

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toContain('"Coming from 0.5.0" in the README');
    expect(message).toContain('Nothing was changed');
    expect(message).not.toMatch(/restart|start again|null values/i);
    expect(await everything()).toEqual(before);
  });
});
