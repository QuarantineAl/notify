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

  it('drops an event tried again after a newer one for the same line was sent', async () => {
    const outbox = createOutbox<{ t: { n: number } }>({ app: 'wishora' });
    const add = (key: string, collapseKey: string, sub: string) =>
      outbox.enqueue(db, {
        type: 't',
        params: { n: 1 },
        recipients: [{ sub }],
        idempotencyKey: key,
        collapseKey,
        href: '/',
      });
    await add('old', 'chat:1', 'ana');
    await add('old, other person', 'chat:1', 'ben');
    await add('old, other line', 'chat:2', 'ana');
    const sent: string[] = [];
    const answer = { eventId: 'x', duplicate: false };
    await relayOnce({ db, publish: () => Promise.reject(new Error('down')) });
    await add('new', 'chat:1', 'ana');
    const publish = async (event: NotifyEvent) => {
      sent.push(event.idempotencyKey);
      return answer;
    };
    await pool.query(`update notify_outbox set next_attempt_at = now() + interval '1 hour' where attempts > 0`);
    await relayOnce({ db, publish });
    expect(sent).toEqual(['new']);
    await pool.query(`update notify_outbox set next_attempt_at = now()`);
    expect(await relayOnce({ db, publish })).toMatchObject({ claimed: 3, sent: 3, retrying: 0 });
    expect(sent).toEqual(['new', 'old, other person', 'old, other line']);
    const pending = await pool.query(`select count(*)::int as n from notify_outbox where sent_at is null`);
    expect(pending.rows[0].n).toBe(0);
  });

  it('sends an event tried again while the newer one still waits', async () => {
    const outbox = createOutbox<{ t: { n: number } }>({ app: 'wishora' });
    const add = (key: string) =>
      outbox.enqueue(db, {
        type: 't',
        params: { n: 1 },
        recipients: [{ sub: 'cy' }],
        idempotencyKey: key,
        collapseKey: 'chat:3',
        href: '/',
      });
    await add('first');
    await relayOnce({ db, publish: () => Promise.reject(new Error('down')) });
    await add('second');
    await pool.query(`update notify_outbox set next_attempt_at = now()`);
    const sent: string[] = [];
    await relayOnce({
      db,
      publish: async (event) => {
        sent.push(event.idempotencyKey);
        return { eventId: 'x', duplicate: false };
      },
    });
    expect(sent).toEqual(['first', 'second']);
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
