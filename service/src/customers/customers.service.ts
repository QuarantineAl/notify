import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import { AppsService, noSuchApp } from '../apps/apps.service.js';
import { noSuchCustomer } from '../auth/refusals.js';
import type { CustomerId, Scope } from '../auth/scope.js';
import { NotifyError } from '../common/notify-error.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db, HeldCustomer, SqlExecutor, Tx } from '../db/database.js';
import { refusing } from '../db/refusals.js';
import { customers } from '../db/schema.js';
import { BOSS, type Boss, REMOVE_CUSTOMER } from '../jobs/jobs.module.js';

// The job that removes a customer (removal/).
export interface RemovalJob {
  customerId: string;
}

export interface Customer {
  id: string;
  name: string;
  pausedAt: Date | null;
  // Since when it is being removed. From then on nothing of it may be used.
  removingSince: Date | null;
}

const CUSTOMER = {
  id: customers.id,
  name: customers.name,
  pausedAt: customers.pausedAt,
  removingSince: customers.removingSince,
};

const REFUSALS = {
  customers_name: { code: 'name-taken', path: 'name', message: 'There is a customer with this name' },
  apps_pkey: { code: 'app-taken', path: 'app', message: 'There is an app with this name' },
  apps_publisher: { code: 'publisher-taken', path: 'publisherId', message: 'Another app has this machine user' },
};

// The customers and which apps they have. Every change is in the history.
@Injectable()
export class CustomersService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly apps: AppsService,
    private readonly log: AdminLog,
    @Inject(BOSS) private readonly boss: Boss,
  ) {}

  // By name.
  async list(scope: Scope, db: Db = this.database.db): Promise<Customer[]> {
    return db
      .select(CUSTOMER)
      .from(customers)
      .where(scope.within(customers.id))
      .orderBy(sql`lower(${customers.name})`);
  }

  // The customers of the scope with their apps, by name, without those that are
  // being removed: they appear nowhere, also not for the owner. `chosen`: what
  // the filters leave of the apps. A filter that names something else is
  // refused like one that names nothing. `db`: inside a transaction, that
  // transaction's.
  async withApps(scope: Scope, { customer, app }: { customer?: string; app?: string } = {}, db: Db = this.database.db) {
    const customers = (await this.list(scope, db)).filter(({ removingSince }) => removingSince === null);
    const ids = new Set(customers.map(({ id }) => id));
    if (customer && !ids.has(customer)) throw noSuchCustomer();
    const apps = (await this.apps.list(scope, db)).filter(({ customerId }) => ids.has(customerId));
    const chosen = apps.filter((one) => (!app || one.app === app) && (!customer || one.customerId === customer));
    if (app && !chosen.length) throw noSuchApp();
    return { customers, apps, chosen };
  }

  // Not for the page, as it takes any id: for the worker, and for services
  // whose own id is checked. `db`: inside a transaction, that transaction's.
  async require(id: string, db: Db = this.database.db): Promise<Customer> {
    const [customer] = await db.select(CUSTOMER).from(customers).where(eq(customers.id, id));
    return found(customer);
  }

  // Whether anyone may still come in for this app: not once its customer is
  // being removed, or is gone. Asked at each request and kept nowhere, so that
  // it counts at once in every process.
  async isOpen(app: string): Promise<boolean> {
    const customerId = await this.apps.findCustomerIdOf(app);
    if (!customerId) return false;
    const [customer] = await this.database.db.select(CUSTOMER).from(customers).where(eq(customers.id, customerId));
    return customer !== undefined && customer.removingSince === null;
  }

  // Which of these are being removed. For the guard: their people see nothing
  // of them any more.
  async removingAmong(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.database.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(inArray(customers.id, ids), isNotNull(customers.removingSince)));
    return new Set(rows.map(({ id }) => id));
  }

  // First in the transaction of every change to what belongs to a customer: it
  // must not be being removed, and no removal begins until the change is done.
  async requireUnremoved(id: string, db: Db): Promise<void> {
    const [customer] = await db.select(CUSTOMER).from(customers).where(eq(customers.id, id)).for('key share');
    unremoved(customer);
  }

  // Runs `work` in a transaction that holds the customer's row, so that
  // changes to what belongs to it come one after the other. For modules that
  // may not read the table themselves.
  async holding<T>(id: CustomerId, work: (held: HeldCustomer) => Promise<T>): Promise<T> {
    return this.database.transaction(async (tx) => {
      const [row] = await tx.db.select(CUSTOMER).from(customers).where(eq(customers.id, id)).for('update');
      unremoved(row);
      return work({ id, db: tx.db } as HeldCustomer);
    });
  }

  async create(by: By, { name }: { name: string }): Promise<{ id: string }> {
    return this.save(async ({ db }) => {
      const [row] = await db.insert(customers).values({ name }).returning({ id: customers.id });
      const { id } = row!;
      await this.log.add(db, { ...by, customerId: id, subject: name, action: 'added', object: 'customer' });
      return { id };
    });
  }

  async change(by: By, id: CustomerId, { name, paused }: { name?: string; paused?: boolean }): Promise<void> {
    await this.save(async ({ db }) => {
      const [row] = await db.select(CUSTOMER).from(customers).where(eq(customers.id, id)).for('update');
      const customer = unremoved(row);
      const renamed = name !== undefined && name !== customer.name;
      const switched = paused !== undefined && paused !== (customer.pausedAt !== null);
      if (!renamed && !switched) return;
      await db
        .update(customers)
        .set({
          ...(renamed && { name }),
          ...(switched && { pausedAt: paused ? sql`now()` : null }),
          updatedAt: sql`now()`,
        })
        .where(eq(customers.id, id));
      const entry = { ...by, customerId: id, subject: name ?? customer.name, object: 'customer' } as const;
      if (renamed) await this.log.add(db, { ...entry, action: 'changed', fields: ['name'] });
      if (switched) await this.log.add(db, { ...entry, action: paused ? 'paused' : 'resumed' });
    });
  }

  async addApp(by: By, id: CustomerId, { app, publisherId }: { app: string; publisherId: string }): Promise<void> {
    await this.save(async ({ db }) => {
      await this.requireUnremoved(id, db);
      await this.apps.add(db, id, { app, publisherId });
      await this.log.add(db, { ...by, customerId: id, subject: app, action: 'added', object: 'app' });
    });
  }

  // From here on the customer is refused everywhere, and a job deletes what it
  // has (removal/). Can't be taken back. Asked again it does nothing more.
  async askRemoval(by: By, id: CustomerId, name: string): Promise<void> {
    await this.database.transaction(async ({ db, sql: executor }) => {
      const [row] = await db.select(CUSTOMER).from(customers).where(eq(customers.id, id)).for('update');
      const customer = found(row);
      if (name !== customer.name) {
        const message = 'This is not the name of the customer';
        throw new NotifyError('invalid', 'wrong-name', message, [{ path: 'name', message }]);
      }
      if (customer.removingSince) return;
      await db
        .update(customers)
        .set({ removingSince: sql`now()`, updatedAt: sql`now()` })
        .where(eq(customers.id, id));
      // The one line that stays.
      await this.log.add(db, { ...by, customerId: id, subject: name, action: 'removed', object: 'customer' });
      await this.sendRemoval(id, executor);
    });
  }

  // For the worker: the removals that aren't done, the oldest first.
  async unfinishedRemovals(): Promise<{ id: string; since: Date }[]> {
    const rows = await this.database.db
      .select(CUSTOMER)
      .from(customers)
      .where(isNotNull(customers.removingSince))
      .orderBy(customers.removingSince);
    return rows.map(({ id, removingSince }) => ({ id, since: removingSince! }));
  }

  // `singletonKey`: pg-boss takes no second one while one waits or runs, so
  // sending it again is harmless.
  async sendRemoval(id: string, db?: SqlExecutor): Promise<void> {
    const job: RemovalJob = { customerId: id };
    await this.boss.send(REMOVE_CUSTOMER, job, { ...(db && { db }), group: { id }, singletonKey: id });
  }

  // Takes the caller's `db`: the app's accounts may change with it.
  async changePublisher(db: Db, by: By, id: CustomerId, app: string, publisherId: string): Promise<void> {
    if (!(await refusing(REFUSALS, () => this.apps.changePublisher(db, id, app, publisherId)))) return;
    const fields = ['publisherId'];
    await this.log.add(db, { ...by, customerId: id, subject: app, action: 'changed', object: 'app', fields });
  }

  private save<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return refusing(REFUSALS, () => this.database.transaction(work));
  }
}

function found(customer: Customer | undefined): Customer {
  if (!customer) throw noSuchCustomer();
  return customer;
}

function unremoved(row: Customer | undefined): Customer {
  const customer = found(row);
  if (customer.removingSince) {
    throw new NotifyError('invalid', 'being-removed', 'This customer is being removed, so nothing can be changed');
  }
  return customer;
}
