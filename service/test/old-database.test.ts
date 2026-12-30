import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectionOptions, runMigrations } from '../src/db/database.js';
import { createDatabase, type TestDatabase } from './support/harness.js';

const MIGRATIONS = fileURLToPath(new URL('../drizzle', import.meta.url));
// 0000 to 0003.
const MIGRATIONS_OF_0_5_0 = 4;
// 0000 to 0007.
const MIGRATIONS_OF_0_6_0 = 8;

// A copy of the migrations as an older version had them.
async function firstMigrations(count: number): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'notify-old-'));
  await cp(MIGRATIONS, folder, { recursive: true });
  const journal = join(folder, 'meta/_journal.json');
  const { entries, ...rest } = JSON.parse(await readFile(journal, 'utf8'));
  await writeFile(journal, JSON.stringify({ ...rest, entries: entries.slice(0, count) }));
  return folder;
}

describe('a database that 0.5.0 has used', () => {
  let oldMigrations: string;
  let database: TestDatabase;
  let client: pg.Client;

  beforeAll(async () => {
    oldMigrations = await firstMigrations(MIGRATIONS_OF_0_5_0);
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

describe('a database that 0.6.0 has used', () => {
  let oldMigrations: string;
  let database: TestDatabase;
  let client: pg.Client;

  beforeAll(async () => {
    oldMigrations = await firstMigrations(MIGRATIONS_OF_0_6_0);
    database = await createDatabase();
    client = new pg.Client(connectionOptions(database.config));
    await client.connect();
    await migrate(drizzle(client), { migrationsFolder: oldMigrations });
  });

  afterAll(async () => {
    await client?.end();
    await database?.drop();
    await rm(oldMigrations, { recursive: true, force: true });
  });

  // A row in every table, by plain SQL: the schema in the code is newer.
  const FILL = `
    insert into customers (id, name) values ('00000000-0000-4000-8000-000000000001', 'Qualitech');
    insert into apps (app, customer_id, publisher_id)
      values ('wishora', '00000000-0000-4000-8000-000000000001', '1');
    insert into accounts (id, customer_id, channel, provider, name, settings, secret_sealed, key_mark)
      values ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001',
        'push', 'expo', 'Expo', '{}', 'sealed', 'mark');
    insert into app_accounts (app, customer_id, channel, account_id)
      values ('wishora', '00000000-0000-4000-8000-000000000001', 'push', '00000000-0000-4000-8000-000000000002');
    insert into account_status (account_id, settings_at) values ('00000000-0000-4000-8000-000000000002', now());
    insert into bell_status (app) values ('wishora');
    insert into worker_status (seen_at) values (now());
    insert into event_types (app, type, params_schema, templates, channels) values ('wishora', 't', '{}', '{}', '{}');
    insert into idempotency_keys (app, key, type, recipients) values ('wishora', 'k', 't', 1);
    insert into notifications (event_id, event_seq, app, recipient, type, href, params)
      values (gen_random_uuid(), 1, 'wishora', 'ana', 't', '/', '{}');
    insert into devices (app, id, recipient, token, platform)
      values ('wishora', gen_random_uuid(), 'ana', 'phone', 'ios');
    insert into deliveries (event_id, app, recipient, channel, token)
      values (gen_random_uuid(), 'wishora', 'ana', 'push', 'phone');
    insert into email_addresses (app, recipient, email, digest_seq) values ('wishora', 'ana', 'ana@example.test', 0);
    insert into preferences (app, recipient, channel, enabled) values ('wishora', 'ana', 'push', false);
    insert into digests (app, recipient, after_seq, upto_seq) values ('wishora', 'ana', 0, 1);
    insert into daily_counts (day, app, type, channel, outcome, number)
      values ('2026-12-30', 'wishora', 't', 'push', 'sent', 1);
    insert into admin_log (admin_id, admin_email, action, object, customer_id, subject, result, request_id)
      values ('owner', 'owner@example.test', 'added', 'customer', '00000000-0000-4000-8000-000000000001',
        'Qualitech', 'ok', 'r'),
      ('owner', null, 'changed', 'account', null, null, 'ok', 'r')`;

  it('is taken over with its rows, and its history and accounts are the owner’s', async () => {
    await client.query(FILL);
    const { rows: tables } = await client.query<{ name: string }>(
      `select table_name as name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    const everyRow = async () => {
      const found: Record<string, unknown[]> = {};
      for (const { name } of tables) found[name] = (await client.query(`select * from "${name}" order by 1`)).rows;
      return found;
    };
    const before = await everyRow();
    for (const [table, rows] of Object.entries(before)) expect(rows, table).not.toHaveLength(0);

    await runMigrations(database.config);

    expect(await everyRow()).toEqual({
      ...before,
      customers: before.customers!.map((row) => ({ ...(row as object), removing_since: null })),
      admin_log: before.admin_log!.map((row) => ({ ...(row as object), by_team: true, number: null })),
      accounts: before.accounts!.map((row) => ({ ...(row as object), private_allowed: true })),
      worker_status: before.worker_status!.map((row) => ({ ...(row as object), counted_at: null })),
      deliveries: before.deliveries!.map((row) => ({ ...(row as object), tenant: null })),
    });
    expect((await client.query('select * from members')).rows).toEqual([]);
    expect((await client.query('select * from retired_apps')).rows).toEqual([]);
    // 0.6.0 must still work, when someone goes back to it. It names neither of
    // the new columns, and only the owner can use it, so both are true.
    const { rows: logged } = await client.query(
      `insert into admin_log (admin_id, action, object, result, request_id)
       values ('x', 'added', 'app', 'ok', 'r') returning by_team`,
    );
    expect(logged).toEqual([{ by_team: true }]);
    const { rows: added } = await client.query(
      `insert into accounts (customer_id, channel, provider, name, settings, secret_sealed, key_mark)
       values ('00000000-0000-4000-8000-000000000001', 'push', 'expo', 'Other', '{}', 'sealed', 'mark')
       returning private_allowed`,
    );
    expect(added).toEqual([{ private_allowed: true }]);
  });
});
