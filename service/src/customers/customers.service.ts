import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import { noSuchCustomer } from '../auth/refusals.js';
import type { CustomerId, Scope } from '../auth/scope.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db, HeldCustomer, Tx } from '../db/database.js';
import { refusing } from '../db/refusals.js';
import { customers } from '../db/schema.js';

export interface Customer {
  id: string;
  name: string;
  pausedAt: Date | null;
}

const CUSTOMER = { id: customers.id, name: customers.name, pausedAt: customers.pausedAt };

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
  ) {}

  // By name.
  async list(scope: Scope): Promise<Customer[]> {
    return this.database.db
      .select(CUSTOMER)
      .from(customers)
      .where(scope.within(customers.id))
      .orderBy(sql`lower(${customers.name})`);
  }

  // Not for the page, as it takes any id: for the worker, and for services
  // whose own id is checked. `db`: inside a transaction, that transaction's.
  async require(id: string, db: Db = this.database.db): Promise<Customer> {
    const [customer] = await db.select(CUSTOMER).from(customers).where(eq(customers.id, id));
    return found(customer);
  }

  // Runs `work` in a transaction that holds the customer's row, so that
  // changes to what belongs to it come one after the other. For modules that
  // may not read the table themselves.
  async holding<T>(id: CustomerId, work: (held: HeldCustomer) => Promise<T>): Promise<T> {
    return this.database.transaction(async (tx) => {
      const [row] = await tx.db.select(CUSTOMER).from(customers).where(eq(customers.id, id)).for('update');
      found(row);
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
      const customer = found(row);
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
      await this.require(id, db);
      await this.apps.add(db, id, { app, publisherId });
      await this.log.add(db, { ...by, customerId: id, subject: app, action: 'added', object: 'app' });
    });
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
