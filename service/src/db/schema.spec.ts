import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgliteDatabase } from '../testing/pglite.js';
import type { Database } from './database.js';
import { mailSettings, pushSettings } from './schema.js';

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

// The rules the database itself keeps for the settings of the admin page.
describe('settings tables', () => {
  let database: Database & { close(): Promise<void> };

  beforeAll(async () => {
    database = await pgliteDatabase();
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    await database.db.delete(mailSettings);
    await database.db.delete(pushSettings);
  });

  // Drizzle's error names the query; the database's reason is its cause.
  const refusedBy = (constraint: string) => ({ cause: { message: expect.stringContaining(constraint) } });
  const changedAt = new Date();
  const account = {
    host: 'mail.example.test',
    port: 587,
    loginUser: 'notify',
    fromAddress: 'notify@example.test',
    passwordSealed: 'sealed',
    keyMark: 'mark',
  };

  it('holds a whole mail account or none', async () => {
    await database.db.insert(mailSettings).values({ changedAt });
    await database.db.update(mailSettings).set(account);
    for (const column of Object.keys(account)) {
      await expect(database.db.update(mailSettings).set({ [column]: null }), column).rejects.toMatchObject(
        refusedBy('mail_settings_all_or_none'),
      );
    }
  });

  it('holds a push token only with its key’s mark', async () => {
    await database.db.insert(pushSettings).values({ changedAt });
    await database.db.update(pushSettings).set({ tokenSealed: 'sealed', keyMark: 'mark' });
    for (const half of [{ tokenSealed: null }, { keyMark: null }]) {
      await expect(database.db.update(pushSettings).set(half)).rejects.toMatchObject(
        refusedBy('push_settings_token_and_mark'),
      );
    }
  });

  it.each([
    ['mail', mailSettings, 'mail_settings_one_row'],
    ['push', pushSettings, 'push_settings_one_row'],
  ])('has one row of %s settings', async (_name, table, constraint) => {
    await database.db.insert(table).values({ changedAt });
    await expect(database.db.insert(table).values({ changedAt })).rejects.toThrow();
    await expect(database.db.insert(table).values({ id: 2, changedAt })).rejects.toMatchObject(refusedBy(constraint));
  });
});
