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
      where c.table_schema = 'public' and c.column_name = 'app' and c.table_name <> 'apps'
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
