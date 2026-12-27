import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Database, Db } from '../db/database.js';
import { schema } from '../db/schema.js';

// Postgres in the test process, with notify's migrations applied, for unit
// tests of queries. Jobs and LISTEN need a real server (test/).
export async function pgliteDatabase(): Promise<Database & { close(): Promise<void> }> {
  const client = new PGlite();
  const db = drizzle(client, { schema }) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  return {
    db,
    transaction: (work) =>
      db.transaction((tx) =>
        work({
          db: tx as unknown as Db,
          sql: {
            executeSql: async (text, values) => {
              throw new Error(`Not available on PGlite: ${text.slice(0, 40)} (${values?.length ?? 0} values)`);
            },
          },
        }),
      ),
    close: () => client.close(),
  };
}
