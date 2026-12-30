import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedCustomer } from '../../test/support/customers.js';
import type { Database } from '../db/database.js';
import { customers } from '../db/schema.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { type Right, Scope } from './scope.js';

const RIGHTS: Right[] = ['see', 'manage', 'own'];

describe('Scope', () => {
  let database: Database & { close(): Promise<void> };
  let alpha: string;
  let beta: string;

  beforeAll(async () => {
    database = await pgliteDatabase();
    alpha = await seedCustomer(database, { name: 'Alpha', apps: [] });
    beta = await seedCustomer(database, { name: 'Beta', apps: [] });
  });

  afterAll(async () => {
    await database.close();
  });

  const rightsOn = (scope: Scope, customerId: string) => RIGHTS.filter((right) => scope.allows(customerId, right));
  const namesWithin = async (scope: Scope) =>
    (await database.db.select().from(customers).where(scope.within(customers.id)).orderBy(customers.name)).map(
      ({ name }) => name,
    );

  it('the owner may do everything', async () => {
    expect(Scope.everything.isOwner).toBe(true);
    expect(Scope.everything.customerIds).toBeNull();
    expect(rightsOn(Scope.everything, beta)).toEqual(RIGHTS);
    expect(await namesWithin(Scope.everything)).toEqual(['Alpha', 'Beta']);
  });

  it('a manager may see and manage their own customer and nothing else', async () => {
    const scope = Scope.of([{ customerId: alpha, role: 'manager' }]);
    expect(scope.isOwner).toBe(false);
    expect(scope.customerIds).toEqual([alpha]);
    expect(rightsOn(scope, alpha)).toEqual(['see', 'manage']);
    expect(rightsOn(scope, beta)).toEqual([]);
    expect(await namesWithin(scope)).toEqual(['Alpha']);
  });

  it('a viewer may only see', () => {
    const scope = Scope.of([{ customerId: alpha, role: 'viewer' }]);
    expect(rightsOn(scope, alpha)).toEqual(['see']);
    expect(rightsOn(scope, beta)).toEqual([]);
  });

  it('keeps apart what someone is at each of their customers', async () => {
    const scope = Scope.of([
      { customerId: alpha, role: 'viewer' },
      { customerId: beta, role: 'manager' },
    ]);
    expect(rightsOn(scope, alpha)).toEqual(['see']);
    expect(rightsOn(scope, beta)).toEqual(['see', 'manage']);
    expect(await namesWithin(scope)).toEqual(['Alpha', 'Beta']);
  });

  it('no memberships: within() matches no row', async () => {
    const scope = Scope.of([]);
    expect(scope.isOwner).toBe(false);
    expect(rightsOn(scope, alpha)).toEqual([]);
    expect(await namesWithin(scope)).toEqual([]);
  });
});
