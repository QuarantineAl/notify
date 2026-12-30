import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Database, Db } from '../db/database.js';
import { schema } from '../db/schema.js';

// Postgres in the test process, with notify's migrations applied, for unit
// tests of queries. Jobs and LISTEN need a real server (test/). For code that
// looks for jobs to change there is a queue without any.
export async function pgliteDatabase(): Promise<Database & { close(): Promise<void> }> {
  const client = new PGlite();
  const db = drizzle(client, { schema }) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  await client.exec('create schema pgboss; create table pgboss.job (name text, id uuid, state text, data jsonb)');
  return {
    db,
    transaction: (work) =>
      client.transaction((tx) =>
        work({
          db: drizzle(tx as unknown as PGlite, { schema }) as unknown as Db,
          sql: { executeSql: (text, values) => tx.query(text, values) },
        }),
      ),
    close: () => client.close(),
  };
}
