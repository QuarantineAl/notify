import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomerView, HistoryEntry, MemberRole, MeView } from '../src/admin/admin.contract.js';
import type { CustomerId } from '../src/auth/scope.js';
import { CustomersService } from '../src/customers/customers.service.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { adminLog, members } from '../src/db/schema.js';
import { MembersService } from '../src/members/members.service.js';
import { seedCustomer } from './support/customers.js';
import { call, eventually, type Harness, PUBLIC_URL, startService } from './support/harness.js';

// Someone waits for a lock in this database.
const WAITING = `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;

// Zitadel's ids are numbers.
const [ANA, BEN, CLEO, DORA] = ['11', '22', '33', '44'];

describe('the people of a customer', () => {
  let service: Harness;
  let database: Database;
  let bistro: CustomerId;
  let cafe: CustomerId;

  const loginOf = (id: string, email?: string) => service.zitadel.loginToken(id, { roles: ['notify:member'], email });
  const owner = () => service.zitadel.loginToken('1', { roles: ['notify:admin'], email: 'owner@team.test' });
  const ana = () => loginOf(ANA, 'ana@bistro.test');
  const ben = () => loginOf(BEN, 'ben@bistro.test');
  const send = async (method: string, path: string, bearer: Promise<string>, body: unknown = {}) =>
    call(service.url, method, `/admin/api${path}`, {
      bearer: await bearer,
      origin: PUBLIC_URL,
      body: method === 'GET' ? undefined : body,
    });
  const add = (customerId: string, id: string, role: MemberRole, bearer = owner()) =>
    send('POST', `/customers/${customerId}/people`, bearer, { id, role });
  const change = (customerId: string, id: string, role: MemberRole, bearer: Promise<string>) =>
    send('PATCH', `/customers/${customerId}/people/${id}`, bearer, { role });
  const remove = (customerId: string, id: string, bearer: Promise<string>) =>
    send('DELETE', `/customers/${customerId}/people/${id}`, bearer);
  const peopleOf = async (customerId: string, bearer = owner()) => {
    const { customers } = (await send('GET', '/customers', bearer)).body as { customers: CustomerView[] };
    return customers.find(({ id }) => id === customerId)!.people;
  };
  const rolesOf = async (customerId: string) =>
    Object.fromEntries((await peopleOf(customerId)).map(({ id, role }) => [id, role]));
  const me = async (bearer: Promise<string>) => (await send('GET', '/me', bearer)).body as MeView;
  const seed = async (customerId: CustomerId, userId: string, role: MemberRole) => {
    await database.db.insert(members).values({ customerId, userId, role });
  };

  beforeAll(async () => {
    service = await startService('admin');
    database = service.app.get<Database>(DATABASE);
  });

  beforeEach(async () => {
    // Each refusal is warned about.
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const name = Math.random().toString(36).slice(2);
    bistro = await seedCustomer(database, { name: `bistro ${name}`, apps: [] });
    cafe = await seedCustomer(database, { name: `cafe ${name}`, apps: [] });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await database.db.delete(members);
    await database.db.delete(adminLog);
  });

  afterAll(async () => {
    await service?.close();
  });

  it('the owner adds a person, who then sees the customer at the next request', async () => {
    const bearer = ana();
    expect((await me(bearer)).customers).toEqual([]);
    expect((await add(bistro, ANA, 'viewer')).status).toBe(204);
    expect((await me(bearer)).customers).toMatchObject([{ id: bistro, role: 'viewer' }]);
  });

  it('refuses a person who is there already', async () => {
    await seed(bistro, ANA, 'viewer');
    const answer = await add(bistro, ANA, 'manager');
    expect(answer).toMatchObject({ status: 422, body: { code: 'already-there', errors: [{ path: 'id' }] } });
    expect(await rolesOf(bistro)).toEqual({ [ANA]: 'viewer' });
    expect(await database.db.$count(adminLog)).toBe(0);
  });

  it('refuses what is no Zitadel id or role, and a customer that does not exist', async () => {
    for (const id of ['', 'ana', '1'.repeat(31), '1 ']) expect((await add(bistro, id, 'viewer')).status, id).toBe(400);
    expect((await add(bistro, ANA, 'owner' as MemberRole)).status).toBe(400);
    expect((await change(bistro, 'ana', 'viewer', owner())).status).toBe(400);
    const nobody = '00000000-0000-4000-8000-000000000000';
    expect(await add(nobody, ANA, 'viewer')).toMatchObject({ status: 404, body: { code: 'not-found' } });
    expect(await peopleOf(bistro)).toEqual([]);
  });

  // A customer never sees who our own people are.
  it('refuses the owner’s own login', async () => {
    const answer = await add(bistro, '1', 'manager');
    expect(answer).toMatchObject({ status: 422, body: { code: 'own-login', errors: [{ path: 'id' }] } });
    expect(await peopleOf(bistro)).toEqual([]);
  });

  it('a customer does not see the address of one of our own people on its list', async () => {
    await seed(bistro, ANA, 'manager');
    await seed(bistro, BEN, 'viewer');
    await me(ben());
    // The same login, now one of our own.
    await me(service.zitadel.loginToken(BEN, { roles: ['notify:admin'], email: 'ben@bistro.test' }));
    expect(await peopleOf(bistro, ana())).toContainEqual(expect.objectContaining({ id: BEN, email: null }));
  });

  it('a manager can not add people', async () => {
    await seed(bistro, ANA, 'manager');
    expect(await add(bistro, BEN, 'viewer', ana())).toMatchObject({ status: 403, body: { code: 'not-allowed' } });
    expect(await rolesOf(bistro)).toEqual({ [ANA]: 'manager' });
  });

  it('a manager changes a role and removes a person', async () => {
    await seed(bistro, ANA, 'manager');
    await seed(bistro, BEN, 'viewer');
    await seed(cafe, BEN, 'viewer');
    expect((await change(bistro, BEN, 'manager', ana())).status).toBe(204);
    expect(await rolesOf(bistro)).toEqual({ [ANA]: 'manager', [BEN]: 'manager' });
    expect((await remove(bistro, BEN, ana())).status).toBe(204);
    expect(await rolesOf(bistro)).toEqual({ [ANA]: 'manager' });
    // Only from this customer.
    expect(await rolesOf(cafe)).toEqual({ [BEN]: 'viewer' });
    const unknown = { status: 404, body: { code: 'not-found' } };
    expect(await remove(bistro, BEN, ana())).toMatchObject(unknown);
    expect(await change(bistro, BEN, 'viewer', ana())).toMatchObject(unknown);
  });

  it('a manager can not remove or demote the last manager, also not themselves', async () => {
    await seed(bistro, ANA, 'manager');
    await seed(bistro, BEN, 'viewer');
    // A manager elsewhere does not count here.
    await seed(cafe, CLEO, 'manager');
    const refused = { status: 422, body: { code: 'last-manager' } };
    expect(await remove(bistro, ANA, ana())).toMatchObject(refused);
    expect(await change(bistro, ANA, 'viewer', ana())).toMatchObject(refused);
    expect(await rolesOf(bistro)).toEqual({ [ANA]: 'manager', [BEN]: 'viewer' });
    // With a second one, they may leave.
    expect((await change(bistro, BEN, 'manager', ana())).status).toBe(204);
    expect((await change(bistro, ANA, 'viewer', ana())).status).toBe(204);
    expect((await remove(bistro, ANA, ben())).status).toBe(204);
    expect(await rolesOf(bistro)).toEqual({ [BEN]: 'manager' });
  });

  it('the owner can remove the last manager', async () => {
    await seed(bistro, ANA, 'manager');
    await seed(cafe, BEN, 'manager');
    expect((await change(bistro, ANA, 'viewer', owner())).status).toBe(204);
    expect((await remove(cafe, BEN, owner())).status).toBe(204);
    expect(await rolesOf(bistro)).toEqual({ [ANA]: 'viewer' });
    expect(await rolesOf(cafe)).toEqual({});
  });

  it.each([
    ['remove', (id: string) => remove(bistro, id, ben())],
    ['demote', (id: string) => change(bistro, id, 'viewer', ben())],
  ])('two managers who %s each other at once: one stays', async (_name, second) => {
    await seed(bistro, ANA, 'manager');
    await seed(bistro, BEN, 'manager');
    const watcher = new pg.Client(service.database.config);
    await watcher.connect();
    try {
      let answer: ReturnType<typeof second> | undefined;
      // Ana removes Ben, and it is not committed yet when Ben's request comes.
      await service.app.get(CustomersService).holding(bistro, async (held) => {
        const by = { admin: { id: ANA, email: null, isOwner: false }, requestId: 'r' };
        await service.app.get(MembersService).remove(held, by, BEN);
        let answered = false;
        answer = second(ANA).finally(() => (answered = true));
        // It waits for the first one, or else it is already through.
        await eventually(async () => answered || (await watcher.query(WAITING)).rowCount);
      });
      expect(await answer).toMatchObject({ status: 422, body: { code: 'last-manager' } });
      expect(await rolesOf(bistro)).toEqual({ [ANA]: 'manager' });
    } finally {
      await watcher.end();
    }
  });

  it('a person of two customers sees both, each with its own role', async () => {
    expect((await add(bistro, CLEO, 'manager')).status).toBe(204);
    expect((await add(cafe, CLEO, 'viewer')).status).toBe(204);
    const bearer = loginOf(CLEO, 'cleo@example.test');
    expect((await me(bearer)).customers).toMatchObject([
      { id: bistro, role: 'manager' },
      { id: cafe, role: 'viewer' },
    ]);
    expect((await change(bistro, CLEO, 'manager', bearer)).status).toBe(204);
    expect(await change(cafe, CLEO, 'manager', bearer)).toMatchObject({ status: 403 });
    expect(await peopleOf(cafe, bearer)).toMatchObject([{ id: CLEO, role: 'viewer' }]);
  });

  it('the address appears after the first visit', async () => {
    await seed(bistro, ANA, 'viewer');
    await add(bistro, DORA, 'viewer');
    expect(await peopleOf(bistro, ana())).toContainEqual({ id: DORA, email: null, role: 'viewer', seenAt: null });
    await me(loginOf(DORA, 'dora@bistro.test'));
    // Those who are on the list see each other's address. By address, those
    // without one last.
    expect(await peopleOf(bistro, ana())).toStrictEqual([
      { id: DORA, email: 'dora@bistro.test', role: 'viewer', seenAt: expect.stringMatching(/:00:00\.000Z$/) },
      { id: ANA, email: null, role: 'viewer', seenAt: null },
    ]);
  });

  it('each change is in the history, with the person’s address or id as its subject', async () => {
    await seed(bistro, ANA, 'manager');
    await me(ana());
    await add(bistro, BEN, 'viewer');
    await change(bistro, BEN, 'manager', ana());
    // To the role they have: nothing happens.
    expect((await change(bistro, BEN, 'manager', ana())).status).toBe(204);
    await me(ben());
    await remove(bistro, BEN, ana());
    await add(bistro, CLEO, 'viewer');

    const { entries } = (await send('GET', `/history?customer=${bistro}`, ana())).body as { entries: HistoryEntry[] };
    const person = { object: 'person', customer: { id: bistro }, fields: [] };
    const team = { by: { team: true, email: null } };
    const byAna = { by: { team: false, email: 'ana@bistro.test' } };
    expect(entries).toMatchObject([
      { ...person, ...team, action: 'added', subject: CLEO },
      { ...person, ...byAna, action: 'removed', subject: 'ben@bistro.test' },
      { ...person, ...byAna, action: 'changed', subject: BEN, fields: ['role'] },
      { ...person, ...team, action: 'added', subject: BEN },
    ]);
    expect(entries).toHaveLength(4);
    expect(await database.db.$count(members, eq(members.userId, BEN))).toBe(0);
  });
});
