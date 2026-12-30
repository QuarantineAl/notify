import { Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { DrizzleQueryError, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { errorText } from '../common/error-text.js';
import type { DatabaseConfig } from '../config.js';
import { schema } from './schema.js';
import type { CustomerId } from '../auth/scope.js';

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

// First in a transaction that only reads: all its queries see the same moment.
export const SAME_MOMENT = sql`set transaction isolation level repeatable read, read only`;

// A transaction that holds one customer's row, so that nobody else changes what
// belongs to it meanwhile. Only CustomersService.holding makes one: what is
// only safe then asks for this and not for any Db. A class for the type check
// only: a protected field is not copied by `{ ...held }`.
export declare class HeldCustomer {
  protected readonly held: true;
  readonly id: CustomerId;
  readonly db: Db;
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

// The database could not be reached, took too long or ended the connection.
export class NoAnswer extends Error {}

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

  // Reads one moment of the database, and fails when that takes longer than
  // `ms`. On a connection of its own, since the pool can be used up by what
  // hangs. Nothing of it stays behind: here it is cut off, and the server ends
  // the transaction by itself, since it wouldn't notice that nobody listens.
  async look<T>(ms: number, work: (tx: Tx) => Promise<T>): Promise<T> {
    const socket = new Socket();
    const client = new pg.Client({
      ...connectionOptions(this.config),
      application_name: 'notify-health',
      options: `-c transaction_timeout=${ms}`,
      stream: () => socket,
    });
    // Without a listener, one that is cut off would end the process.
    client.on('error', () => {});
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new NoAnswer(`No answer within ${ms} ms`)), ms);
    });
    const read = async () => {
      await client.connect().catch((error: Error) => {
        throw new NoAnswer(errorText(error), { cause: error });
      });
      const db = drizzle(client, { schema });
      await client.query('begin');
      await db.execute(SAME_MOMENT);
      const result = await work({ db, sql: { executeSql: (text, values) => client.query(text, values) } });
      await client.query('commit');
      await client.end();
      return result;
    };
    try {
      return await Promise.race([read(), tooLate]);
    } catch (error) {
      const cause = error instanceof DrizzleQueryError ? error.cause : error;
      // FATAL: the server says that it ends the connection.
      const isEnded = socket.destroyed || (cause instanceof pg.DatabaseError && cause.severity === 'FATAL');
      if (error instanceof NoAnswer || !isEnded) throw error;
      throw new NoAnswer(cause instanceof Error ? cause.message : 'The connection ended', { cause: error });
    } finally {
      clearTimeout(timer);
      socket.destroy();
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
    await refuseOldDatabase(client);
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  } finally {
    await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => undefined);
    await client.end();
  }
}

// Every app has a customer since 0.6.0. The migrations can't invent one, and
// without any app they would pass, but drop the saved mail account and keep
// job queues with old settings. So neither is tried.
async function refuseOldDatabase(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ old: boolean }>(
    `select to_regclass('public.apps') is not null and not exists (
       select from pg_attribute
       where attrelid = to_regclass('public.apps') and attname = 'customer_id' and not attisdropped
     ) as old`,
  );
  if (!rows[0]?.old) return;
  throw new Error(
    'This database was used by notify 0.5.0 or older, and this version can not take it over: it has to be emptied first. ' +
      'Nothing was changed. What to do, and what is lost, is under "Coming from 0.5.0" in the README: ' +
      'https://github.com/QuarantineAl/notify#coming-from-050',
  );
}
