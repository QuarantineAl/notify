import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { pgliteDatabase } from '../testing/pglite.js';
import { workerStatus } from './schema.js';

// The rows of an app have no customer column: their app says whose they are.
describe('tables that name an app', () => {
  it('refuse an app that does not exist, and keep one that is still used', async () => {
    const database = await pgliteDatabase();
    const { rows } = (await database.db.execute(sql`
      select c.table_name as "table", f.confdeltype as "onDelete"
      from information_schema.columns c
      left join pg_constraint f
        on f.conrelid = c.table_name::regclass and f.confrelid = 'apps'::regclass and f.contype = 'f'
      where c.table_schema = 'public' and c.column_name = 'app'
        -- retired_apps: names of apps that are gone.
        and c.table_name not in ('apps', 'retired_apps')
      order by 1`)) as { rows: unknown[] };
    await database.close();
    // r: restrict.
    expect(rows).toEqual(
      [
        'app_accounts',
        'bell_status',
        'daily_counts',
        'deliveries',
        'devices',
        'digests',
        'email_addresses',
        'event_types',
        'idempotency_keys',
        'notifications',
        'preferences',
      ].map((table) => ({ table, onDelete: 'r' })),
    );
  });
});

// What Postgres itself runs when an account is removed. Pushes are kept for
// 30 days, so without an index it would read all of them, with rows locked.
it('removing an account finds its pushes by an index', async () => {
  const database = await pgliteDatabase();
  try {
    await database.db.execute(sql`set plan_cache_mode = force_generic_plan`);
    await database.db.execute(sql`set enable_seqscan = off`);
    await database.db.execute(
      sql`prepare forget (uuid) as update deliveries set account_id = null where $1 = account_id`,
    );
    const { rows } = (await database.db.execute(
      sql`explain execute forget ('00000000-0000-4000-8000-000000000000')`,
    )) as { rows: unknown[] };
    expect(JSON.stringify(rows)).toContain('deliveries_account');
  } finally {
    await database.close();
  }
});

// Two workers write the same row.
it('there is one row about the worker', async () => {
  const database = await pgliteDatabase();
  try {
    await database.db.insert(workerStatus).values({ seenAt: new Date() });
    await expect(database.db.insert(workerStatus).values({ id: 2, seenAt: new Date() })).rejects.toMatchObject({
      cause: { message: expect.stringContaining('worker_status_one_row') },
    });
  } finally {
    await database.close();
  }
});
