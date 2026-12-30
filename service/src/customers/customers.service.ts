import { Inject, Injectable } from '@nestjs/common';
import { DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { AdminLog, type By } from '../admin/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import { NotifyError } from '../common/notify-error.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db, Tx } from '../db/database.js';
import { customers } from '../db/schema.js';

export interface Customer {
  id: string;
  name: string;
  pausedAt: Date | null;
}

const CUSTOMER = { id: customers.id, name: customers.name, pausedAt: customers.pausedAt };

// What must be unique, by the name of its rule in the database. The database
// decides, so two admins at once can't both get the same name.
const TAKEN: Record<string, { code: string; path: string; message: string }> = {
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

  async list(): Promise<Customer[]> {
    return this.database.db
      .select(CUSTOMER)
      .from(customers)
      .orderBy(sql`lower(${customers.name})`);
  }

  // `db`: inside a transaction, that transaction's.
  async require(id: string, db: Db = this.database.db): Promise<Customer> {
    const [customer] = await db.select(CUSTOMER).from(customers).where(eq(customers.id, id));
    return found(customer);
  }

  async create(by: By, { name }: { name: string }): Promise<{ id: string }> {
    return this.save(async ({ db }) => {
      const [row] = await db.insert(customers).values({ name }).returning({ id: customers.id });
      const { id } = row!;
      await this.log.add(db, { ...by, customerId: id, subject: name, action: 'added', object: 'customer' });
      return { id };
    });
  }

  async change(by: By, id: string, { name, paused }: { name?: string; paused?: boolean }): Promise<void> {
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

  async addApp(by: By, id: string, { app, publisherId }: { app: string; publisherId: string }): Promise<void> {
    await this.save(async ({ db }) => {
      await this.require(id, db);
      await this.apps.add(db, id, { app, publisherId });
      await this.log.add(db, { ...by, customerId: id, subject: app, action: 'added', object: 'app' });
    });
  }

  // The old machine user is let in for up to a minute more (Publishers).
  async changePublisher(by: By, id: string, app: string, publisherId: string): Promise<void> {
    await this.save(async ({ db }) => {
      if (!(await this.apps.changePublisher(db, id, app, publisherId))) return;
      const fields = ['publisherId'];
      await this.log.add(db, { ...by, customerId: id, subject: app, action: 'changed', object: 'app', fields });
    });
  }

  // One transaction, with a refusal for what is taken.
  private async save<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.database.transaction(work);
    } catch (error) {
      throw takenError(error) ?? error;
    }
  }
}

function found(customer: Customer | undefined): Customer {
  if (!customer) throw new NotifyError('not-found', 'not-found', 'There is no such customer');
  return customer;
}

// Drizzle's error names the query; the database's own is its cause.
function takenError(error: unknown): NotifyError | null {
  const cause = error instanceof DrizzleQueryError ? error.cause : undefined;
  const constraint = cause && 'constraint' in cause ? cause.constraint : undefined;
  const taken = typeof constraint === 'string' ? TAKEN[constraint] : undefined;
  if (!taken) return null;
  const { code, path, message } = taken;
  return new NotifyError('invalid', code, message, [{ path, message }]);
}
