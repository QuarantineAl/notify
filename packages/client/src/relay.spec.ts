import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { outboxSql } from '../test/support/outbox-sql.js';
import { NotifyHttpError } from './client.js';
import type { NotifyEvent } from './contract.js';
import { type AnyPgDatabase, createOutbox, notifyOutbox } from './outbox.js';
import { backoffSeconds, relayOnce } from './relay.js';

type Types = {
  'group.chat': { actor: string; group: string };
  welcome: Record<string, never>;
};

describe('outbox and relay', () => {
  let pglite: PGlite;
  let db: AnyPgDatabase;
  const outbox = createOutbox<Types>({ app: 'wishora' });
  const chat = (key: string) => ({
    type: 'group.chat' as const,
    params: { actor: 'Ana', group: 'G' },
    recipients: [{ sub: 'ben' }],
    idempotencyKey: key,
    href: '/g',
  });

  beforeAll(async () => {
    pglite = new PGlite();
    for (const statement of await outboxSql()) await pglite.exec(statement);
    db = drizzle(pglite) as unknown as AnyPgDatabase;
  });

  afterAll(async () => {
    await pglite.close();
  });

  beforeEach(async () => {
    await db.delete(notifyOutbox);
  });

  it('writes each idempotency key once, with the app', async () => {
    await outbox.enqueue(db, chat('k1'));
    await outbox.enqueue(db, chat('k1'));
    const rows = await db.select().from(notifyOutbox);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.event).toMatchObject({ app: 'wishora', type: 'group.chat' });
  });

  it('checks type and params at compile time', () => {
    // @ts-expect-error: not one of the app's types
    void outbox.enqueue(db, { ...chat('x'), type: 'nope' });
    // @ts-expect-error: a param the type doesn't have
    void outbox.enqueue(db, { ...chat('x'), params: { actor: 'A', group: 'G', email: 'a@b.c' } });
  });

  it('sends in order and marks each sent', async () => {
    for (const key of ['a', 'b', 'c']) await outbox.enqueue(db, chat(key));
    const sent: string[] = [];
    const result = await relayOnce({
      db,
      publish: async (event: NotifyEvent) => {
        sent.push(event.idempotencyKey);
        return { eventId: 'x', duplicate: false };
      },
    });
    expect(result).toEqual({ claimed: 3, sent: 3, retrying: 0, failed: 0 });
    expect(sent).toEqual(['a', 'b', 'c']);
    expect((await relayOnce({ db, publish: async () => ({ eventId: null, duplicate: true }) })).claimed).toBe(0);
  });

  it('retries later after a passing failure, and never again after a refusal', async () => {
    await outbox.enqueue(db, chat('down'));
    await outbox.enqueue(db, chat('bad'));
    const result = await relayOnce({
      db,
      publish: async (event) => {
        if (event.idempotencyKey === 'down') throw new NotifyHttpError(503, 'unavailable', 'down');
        throw new NotifyHttpError(422, 'invalid-params', 'bad params');
      },
    });
    expect(result).toEqual({ claimed: 2, sent: 0, retrying: 1, failed: 1 });
    const rows = await db.select().from(notifyOutbox).orderBy(notifyOutbox.id);
    expect(rows[0]).toMatchObject({ attempts: 1, sentAt: null, failedAt: null, lastError: '503 unavailable: down' });
    expect(rows[0]!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(rows[1]!.failedAt).not.toBeNull();
    // Neither is due now.
    expect((await relayOnce({ db, publish: async () => ({ eventId: null, duplicate: false }) })).claimed).toBe(0);
  });
});

describe('backoffSeconds', () => {
  it('doubles up to the maximum, with jitter', () => {
    expect(backoffSeconds(1, 600, () => 1)).toBe(1);
    expect(backoffSeconds(4, 600, () => 1)).toBe(8);
    expect(backoffSeconds(30, 600, () => 1)).toBe(600);
    expect(backoffSeconds(30, 600, () => 0)).toBe(300);
  });
});
