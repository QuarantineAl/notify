import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import { type CustomerId, Scope } from '../auth/scope.js';
import type { Database, HeldCustomer } from '../db/database.js';
import { adminLog, apps, customers } from '../db/schema.js';
import type { Boss } from '../jobs/jobs.module.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { CustomersService } from './customers.service.js';

const by: By = { admin: { id: 'admin-1', email: 'owner@example.test', isOwner: true }, requestId: 'request-1' };
const NOBODY = '00000000-0000-4000-8000-000000000000' as CustomerId;

describe('CustomersService', () => {
  let database: Database & { close(): Promise<void> };
  let appsService: AppsService;
  let service: CustomersService;

  beforeAll(async () => {
    database = await pgliteDatabase();
    appsService = new AppsService(database);
    service = new CustomersService(database, appsService, new AdminLog(database), {} as Boss);
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    for (const table of [adminLog, apps, customers]) await database.db.delete(table);
  });

  const add = async (name: string) => (await service.create(by, { name })).id as CustomerId;
  const changePublisher = (id: CustomerId, app: string, publisherId: string) =>
    database.transaction(({ db }) => service.changePublisher(db, by, id, app, publisherId));
  const history = () =>
    database.db
      .select({
        customerId: adminLog.customerId,
        subject: adminLog.subject,
        action: adminLog.action,
        object: adminLog.object,
        fields: adminLog.fields,
      })
      .from(adminLog)
      .orderBy(adminLog.seq);

  // For the type check: what runs under a lock takes only what was locked.
  it('a held customer can not be turned into another one', async () => {
    const id = await add('Held');
    await service.holding(id, async (held) => {
      // @ts-expect-error: a copy with another id is not held
      // oxlint-disable-next-line typescript/no-misused-spread -- such a copy is what is tried
      const other: HeldCustomer = { ...held, id: NOBODY };
      expect(other.id).toBe(NOBODY);
    });
  });

  it('lists the customers by name, whatever the case', async () => {
    for (const name of ['beta', 'Gamma', 'Alpha']) await add(name);
    expect((await service.list(Scope.everything)).map(({ name, pausedAt }) => ({ name, pausedAt }))).toEqual([
      { name: 'Alpha', pausedAt: null },
      { name: 'beta', pausedAt: null },
      { name: 'Gamma', pausedAt: null },
    ]);
  });

  it('refuses a second customer with the same name, whatever the case', async () => {
    await add('Qualitech');
    const other = await add('Other');
    const taken = { kind: 'invalid', code: 'name-taken' };
    await expect(add('QUALITECH')).rejects.toMatchObject(taken);
    await expect(service.change(by, other, { name: 'qualitech' })).rejects.toMatchObject(taken);
    expect((await service.list(Scope.everything)).map(({ name }) => name)).toEqual(['Other', 'Qualitech']);
  });

  it('lets a customer change the case of its own name', async () => {
    const id = await add('qualitech');
    await service.change(by, id, { name: 'Qualitech' });
    expect((await service.require(id)).name).toBe('Qualitech');
  });

  it('refuses an app name or a machine user that is taken, also by another customer', async () => {
    const [first, second] = [await add('First'), await add('Second')];
    await service.addApp(by, first, { app: 'wishora', publisherId: '111' });
    await service.addApp(by, first, { app: 'termini', publisherId: '222' });
    for (const id of [first, second]) {
      await expect(service.addApp(by, id, { app: 'wishora', publisherId: '333' })).rejects.toMatchObject({
        kind: 'invalid',
        code: 'app-taken',
      });
      await expect(service.addApp(by, id, { app: 'menuqr', publisherId: '111' })).rejects.toMatchObject({
        kind: 'invalid',
        code: 'publisher-taken',
      });
    }
    await expect(changePublisher(first, 'termini', '111')).rejects.toMatchObject({
      code: 'publisher-taken',
    });
    expect(await appsService.appOfPublisher('111')).toBe('wishora');
    expect(await appsService.appOfPublisher('222')).toBe('termini');
    expect(await appsService.appOfPublisher('333')).toBeNull();
  });

  it('gives an app another machine user, and the old one publishes no more', async () => {
    const id = await add('Qualitech');
    await service.addApp(by, id, { app: 'wishora', publisherId: '111' });
    await changePublisher(id, 'wishora', '222');
    expect(await appsService.appOfPublisher('222')).toBe('wishora');
    expect(await appsService.appOfPublisher('111')).toBeNull();
  });

  it('knows no customer that was never added, and no app of another one', async () => {
    const [first, second] = [await add('First'), await add('Second')];
    await service.addApp(by, first, { app: 'wishora', publisherId: '111' });
    const missing = { kind: 'not-found' };
    await expect(service.require(NOBODY)).rejects.toMatchObject(missing);
    await expect(service.change(by, NOBODY, { paused: true })).rejects.toMatchObject(missing);
    await expect(service.addApp(by, NOBODY, { app: 'menuqr', publisherId: '222' })).rejects.toMatchObject(missing);
    await expect(changePublisher(second, 'wishora', '222')).rejects.toMatchObject(missing);
    await expect(changePublisher(first, 'menuqr', '222')).rejects.toMatchObject(missing);
    await expect(appsService.customerIdOf('menuqr')).rejects.toMatchObject(missing);
    expect(await appsService.appOfPublisher('111')).toBe('wishora');
  });

  it('pauses a customer, and keeps the first time when it is paused again', async () => {
    const id = await add('Qualitech');
    expect(await service.require(id)).toMatchObject({ pausedAt: null });

    await service.change(by, id, { paused: true });
    const { pausedAt } = await service.require(id);
    expect(pausedAt).toBeInstanceOf(Date);
    await service.change(by, id, { paused: true });
    expect(await service.require(id)).toMatchObject({ pausedAt });

    await service.change(by, id, { paused: false });
    expect(await service.require(id)).toMatchObject({ pausedAt: null });
  });

  it('writes each change to the history, with the names of the fields only', async () => {
    const id = await add('Qualitech');
    await service.change(by, id, { name: 'Qualitech Ltd', paused: true });
    await service.change(by, id, { paused: false });
    await service.addApp(by, id, { app: 'wishora', publisherId: '111222333' });
    await changePublisher(id, 'wishora', '444555666');

    const customer = { customerId: id, object: 'customer', fields: [] };
    const app = { customerId: id, object: 'app', subject: 'wishora' };
    expect(await history()).toEqual([
      { ...customer, subject: 'Qualitech', action: 'added' },
      { ...customer, subject: 'Qualitech Ltd', action: 'changed', fields: ['name'] },
      { ...customer, subject: 'Qualitech Ltd', action: 'paused' },
      { ...customer, subject: 'Qualitech Ltd', action: 'resumed' },
      { ...app, action: 'added', fields: [] },
      { ...app, action: 'changed', fields: ['publisherId'] },
    ]);
    expect(JSON.stringify(await database.db.select().from(adminLog))).not.toMatch(/111222333|444555666/);
  });

  it('writes nothing to the history when nothing changed or the change was refused', async () => {
    const id = await add('Qualitech');
    await service.addApp(by, id, { app: 'wishora', publisherId: '111' });
    const before = await history();
    await service.change(by, id, { name: 'Qualitech', paused: false });
    await service.change(by, id, {});
    await changePublisher(id, 'wishora', '111');
    await expect(service.addApp(by, id, { app: 'wishora', publisherId: '222' })).rejects.toThrow();
    expect(await history()).toEqual(before);
  });

  it('changes nothing when the history can not be written', async () => {
    const id = await add('Qualitech');
    vi.spyOn(AdminLog.prototype, 'add').mockRejectedValue(new Error('no history'));
    await expect(add('Other')).rejects.toThrow('no history');
    await expect(service.change(by, id, { paused: true })).rejects.toThrow('no history');
    await expect(service.addApp(by, id, { app: 'wishora', publisherId: '111' })).rejects.toThrow('no history');
    expect(await service.list(Scope.everything)).toEqual([
      { id, name: 'Qualitech', pausedAt: null, removingSince: null },
    ]);
    expect(await appsService.appOfPublisher('111')).toBeNull();
  });
});
