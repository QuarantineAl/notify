import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import type { DatabaseConfig } from '../config.js';
import { schema } from './schema.js';

// Any Drizzle database over notify's schema: node-postgres in the service,
// PGlite in unit tests.
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

// A transaction's connection, for statements other libraries run in the
// same transaction (pg-boss's `db` option).
export interface SqlExecutor {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

export interface Tx {
  db: Db;
  sql: SqlExecutor;
}

// Any key, as long as no other code in this database uses it.
const MIGRATION_LOCK = 7_316_202_612;
const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));

export function connectionOptions(config: DatabaseConfig): pg.ClientConfig {
  return {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    application_name: 'notify',
    connectionTimeoutMillis: 5_000,
  };
}

// What services use: queries, and transactions that other libraries can
// join. PostgresDatabase in the service; a PGlite one in unit tests.
export interface Database {
  readonly db: Db;
  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}

export class PostgresDatabase implements Database {
  readonly pool: pg.Pool;
  readonly db: Db;

  constructor(readonly config: DatabaseConfig) {
    this.pool = new pg.Pool({
      ...connectionOptions(config),
      max: config.poolMax,
      // A runaway query never holds a connection for long.
      options: '-c statement_timeout=10000',
    });
    // An idle connection that drops (a restart, a proxy) is only removed
    // from the pool; without a listener it would end the process.
    this.pool.on('error', (error) => console.error(`Database pool: ${error.message}`));
    this.db = drizzle(this.pool, { schema });
  }

  // One transaction on one connection: Drizzle and pg-boss statements given
  // `tx.sql` commit or roll back together (TXN-01).
  async transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    // A connection whose rollback failed is closed, not reused.
    let broken: Error | undefined;
    try {
      await client.query('begin');
      const result = await work({
        db: drizzle(client, { schema }),
        sql: { executeSql: (text, values) => client.query(text, values) },
      });
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch((rollbackError: unknown) => {
        broken = rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
      });
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

// Brings the schema up to date before anything else starts. The lock is
// taken on its own direct connection, so two copies starting at once
// migrate one after the other (MIGR rules; plan, N-2).
export async function runMigrations(config: DatabaseConfig): Promise<void> {
  const client = new pg.Client(connectionOptions(config));
  await client.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  } finally {
    await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => undefined);
    await client.end();
  }
}
