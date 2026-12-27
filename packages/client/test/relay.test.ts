import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NotifyEvent } from '../src/contract.js';
import { type AnyPgDatabase, createOutbox } from '../src/outbox.js';
import { relayOnce } from '../src/relay.js';
import { outboxSql } from './support/outbox-sql.js';

// Two relays at once, on a real Postgres: every event is sent exactly once.
describe('two relays at once', () => {
  const name = `notify_client_${randomBytes(6).toString('hex')}`;
  let admin: string;
  let pool: pg.Pool;
  let db: AnyPgDatabase;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url)
      throw new Error('TEST_DATABASE_URL is not set: `npm run test:db` needs a Postgres to create databases on');
    admin = url;
    const client = new pg.Client({ connectionString: admin });
    await client.connect();
    await client.query(`create database ${name}`);
    await client.end();
    const target = new URL(admin);
    target.pathname = `/${name}`;
    pool = new pg.Pool({ connectionString: target.toString(), max: 10 });
    for (const statement of await outboxSql()) await pool.query(statement);
    db = drizzle(pool) as unknown as AnyPgDatabase;
  });

  afterAll(async () => {
    await pool?.end();
    const client = new pg.Client({ connectionString: admin });
    await client.connect();
    await client.query(`drop database if exists ${name} with (force)`);
    await client.end();
  });

  it('never sends one row twice', async () => {
    const outbox = createOutbox<{ t: { n: number } }>({ app: 'wishora' });
    for (let n = 0; n < 300; n++) {
      await outbox.enqueue(db, {
        type: 't',
        params: { n },
        recipients: [{ sub: 's' }],
        idempotencyKey: `k${n}`,
        href: '/',
      });
    }
    const sent: string[] = [];
    const publish = async (event: NotifyEvent) => {
      sent.push(event.idempotencyKey);
      await new Promise((resolve) => setTimeout(resolve, 1));
      return { eventId: 'x', duplicate: false };
    };
    const relay = async () => {
      while ((await relayOnce({ db, publish, batchSize: 25 })).claimed > 0);
    };
    await Promise.all([relay(), relay(), relay()]);
    expect(sent).toHaveLength(300);
    expect(new Set(sent).size).toBe(300);
    const pending = await pool.query(`select count(*)::int as n from notify_outbox where sent_at is null`);
    expect(pending.rows[0].n).toBe(0);
  });
});
