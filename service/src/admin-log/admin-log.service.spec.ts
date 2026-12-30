import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Admin } from '../auth/access.js';
import { Scope } from '../auth/scope.js';
import type { Database } from '../db/database.js';
import { adminLog, customers } from '../db/schema.js';
import { seedCustomer } from '../../test/support/customers.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { AdminLog } from './admin-log.service.js';

const owner: Admin = { id: 'admin-1', email: 'owner@example.test', isOwner: true };
const noCustomer = { customerId: null, subject: null };

describe('AdminLog', () => {
  let database: Database & { close(): Promise<void> };
  let log: AdminLog;

  beforeAll(async () => {
    database = await pgliteDatabase();
    log = new AdminLog(database);
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    await database.db.delete(adminLog);
    await database.db.delete(customers);
  });

  const add = (requestId: string, admin = owner) =>
    log.add(database.db, { ...noCustomer, admin, action: 'changed', object: 'account', requestId });

  // The fields say which entry is which.
  const addNumbered = async (from: number, to: number) => {
    for (let n = from; n <= to; n++) {
      await log.add(database.db, {
        ...noCustomer,
        admin: owner,
        action: 'changed',
        object: 'account',
        fields: [`${n}`],
        requestId: 'r',
      });
    }
  };
  const numbers = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => `${from - i}`);

  it('saves who did what, and shows it without their id or the request id', async () => {
    await log.add(database.db, {
      ...noCustomer,
      admin: owner,
      action: 'changed',
      object: 'account',
      fields: ['host', 'password'],
      requestId: 'request-1',
    });
    await log.add(database.db, {
      ...noCustomer,
      admin: { id: 'member-1', email: null, isOwner: false },
      action: 'removed',
      object: 'account',
      requestId: 'request-2',
    });

    const at = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(await log.list(Scope.everything, { before: null, customer: null })).toStrictEqual({
      entries: [
        {
          at,
          by: { team: false, email: null },
          action: 'removed',
          object: 'account',
          fields: [],
          number: null,
          ...noCustomer,
        },
        {
          at,
          by: { team: true, email: 'owner@example.test' },
          action: 'changed',
          object: 'account',
          fields: ['host', 'password'],
          number: null,
          ...noCustomer,
        },
      ],
      next: null,
    });
    expect(await database.db.select({ requestId: adminLog.requestId, result: adminLog.result }).from(adminLog)).toEqual(
      expect.arrayContaining([
        { requestId: 'request-1', result: 'ok' },
        { requestId: 'request-2', result: 'ok' },
      ]),
    );
  });

  it('gives 20 at a time, newest first, with no gap or repeat when one is added in between', async () => {
    await addNumbered(1, 25);
    const first = await log.list(Scope.everything, { before: null, customer: null });
    expect(first.entries.map((entry) => entry.fields[0])).toEqual(numbers(25, 6));

    await addNumbered(26, 26);
    const second = await log.list(Scope.everything, { before: first.next, customer: null });
    expect(second.entries.map((entry) => entry.fields[0])).toEqual(numbers(5, 1));
    expect(second.next).toBeNull();
  });

  it('gives one customer’s history, page by page, without what others did', async () => {
    const one = await seedCustomer(database, { name: 'One', apps: [] });
    const two = await seedCustomer(database, { name: 'Two', apps: [] });
    const paused = { admin: owner, action: 'paused', object: 'customer', requestId: 'r' } as const;
    for (let n = 1; n <= 21; n++) {
      await log.add(database.db, { ...paused, customerId: one, subject: 'One', fields: [`${n}`] });
      await log.add(database.db, { ...paused, customerId: two, subject: 'Two', fields: ['two'] });
      await addNumbered(100, 100);
    }
    const first = await log.list(Scope.everything, { before: null, customer: one });
    expect(first.entries.map((entry) => entry.fields[0])).toEqual(numbers(21, 2));
    expect(first.entries[0]).toMatchObject({ customerId: one, subject: 'One' });
    const second = await log.list(Scope.everything, { before: first.next, customer: one });
    expect(second.entries.map((entry) => entry.fields[0])).toEqual(['1']);
    expect(second.next).toBeNull();
  });

  it('tells a customer’s people only of their own, and of the team no address', async () => {
    const one = await seedCustomer(database, { name: 'One', apps: [] });
    const two = await seedCustomer(database, { name: 'Two', apps: [] });
    const paused = { action: 'paused', object: 'customer', requestId: 'r' } as const;
    const manager: Admin = { id: 'member-1', email: 'manager@example.test', isOwner: false };
    await add('of no customer');
    await log.add(database.db, { ...paused, admin: owner, customerId: one, subject: 'One' });
    await log.add(database.db, { ...paused, admin: manager, customerId: one, subject: 'One' });
    await log.add(database.db, { ...paused, admin: owner, customerId: two, subject: 'Two' });

    const scope = Scope.of([{ customerId: one, role: 'viewer' }]);
    const { entries } = await log.list(scope, { before: null, customer: null });
    expect(entries.map(({ customerId, by }) => ({ customerId, by }))).toEqual([
      { customerId: one, by: { team: false, email: 'manager@example.test' } },
      { customerId: one, by: { team: true, email: null } },
    ]);
    expect((await log.list(scope, { before: null, customer: two })).entries).toEqual([]);
    expect((await log.list(Scope.of([]), { before: null, customer: null })).entries).toEqual([]);
  });

  it('says there is nothing older when exactly 20 are left', async () => {
    await addNumbered(1, 20);
    const page = await log.list(Scope.everything, { before: null, customer: null });
    expect(page.entries).toHaveLength(20);
    expect(page.next).toBeNull();
  });

  it('adds with the caller’s transaction, so a failed change leaves no history', async () => {
    const failed = database.transaction(async ({ db }) => {
      await log.add(db, { ...noCustomer, admin: owner, action: 'changed', object: 'account', requestId: 'r' });
      throw new Error('the change failed');
    });
    await expect(failed).rejects.toThrow('the change failed');
    expect((await log.list(Scope.everything, { before: null, customer: null })).entries).toEqual([]);
  });

  it('counts the tests one admin asked for in the last minutes', async () => {
    const tested = { ...noCustomer, admin: owner, action: 'tested', object: 'account', requestId: 'r' } as const;
    await log.add(database.db, tested);
    await log.add(database.db, tested);
    await log.add(database.db, { ...tested, admin: { id: 'admin-2', email: null, isOwner: true } });
    await add('r');
    await database.db.insert(adminLog).values({
      adminId: owner.id,
      byTeam: true,
      action: 'tested',
      object: 'account',
      result: 'ok',
      requestId: 'r',
      at: sql`now() - make_interval(mins => 11)`,
    });

    expect(await log.testsSince(database.db, owner.id, 10)).toBe(2);
    expect(await log.testsSince(database.db, owner.id, 12)).toBe(3);
    expect(await log.testsSince(database.db, 'nobody', 10)).toBe(0);
  });

  it('finds the address of who made an entry', async () => {
    const { id } = await add('r');
    await add('r', { id: 'admin-2', email: 'other@example.test', isOwner: true });
    expect(await log.adminEmail(id)).toBe('owner@example.test');
    expect(await log.adminEmail(crypto.randomUUID())).toBeNull();
  });
});
