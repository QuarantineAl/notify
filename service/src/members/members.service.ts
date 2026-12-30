import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { MemberRole, PersonView, PostPerson } from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import type { Admin } from '../auth/access.js';
import type { CustomerId, Membership, Scope } from '../auth/scope.js';
import { NotifyError } from '../common/notify-error.js';
import type { Database, Db, HeldCustomer } from '../db/database.js';
import { DATABASE } from '../db/db.module.js';
import { members } from '../db/schema.js';

// Which customers someone belongs to, and as what. Every change is in the
// history.
//
// The changes need the customer held (CustomersService.holding), so that they
// come one after the other.
@Injectable()
export class MembersService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly log: AdminLog,
  ) {}

  // For the guard, at every request: so taking someone off the list works at
  // their next one.
  async membershipsOf(userId: string): Promise<Membership[]> {
    return this.database.db
      .select({ customerId: members.customerId, role: members.role })
      .from(members)
      .where(eq(members.userId, userId));
  }

  // Keeps who they are for the others of their customers. Called whenever the
  // page is opened, and writes only when something changed, or once an hour.
  async visited({ id, email, isOwner }: Admin): Promise<void> {
    // Of our own people a customer sees no address, also not one kept from
    // before they were ours.
    if (isOwner) {
      await this.database.db
        .update(members)
        .set({ email: null })
        .where(and(eq(members.userId, id), isNotNull(members.email)));
      return;
    }
    const thisHour = sql`date_trunc('hour', now())`;
    await this.database.db
      .update(members)
      .set({ email, seenAt: thisHour })
      .where(
        and(
          eq(members.userId, id),
          sql`(${members.seenAt} is distinct from ${thisHour} or ${members.email} is distinct from ${email}::text)`,
        ),
      );
  }

  // By address, those without one last.
  async listFor(scope: Scope): Promise<(PersonView & { customerId: string })[]> {
    const rows = await this.database.db
      .select({
        customerId: members.customerId,
        id: members.userId,
        email: members.email,
        role: members.role,
        seenAt: members.seenAt,
      })
      .from(members)
      .where(scope.within(members.customerId))
      .orderBy(sql`lower(${members.email})`, members.userId);
    return rows.map(({ seenAt, ...person }) => ({ ...person, seenAt: seenAt?.toISOString() ?? null }));
  }

  // Only our own login can be told apart here: adding another one of our own
  // people is up to us.
  async add({ db, id: customerId }: HeldCustomer, by: By, { id, role }: PostPerson): Promise<void> {
    if (id === by.admin.id) throw invalidId('own-login', 'This is your own id. You see every customer already');
    const added = await db
      .insert(members)
      .values({ customerId, userId: id, role })
      .onConflictDoNothing()
      .returning({ userId: members.userId });
    if (!added.length) throw invalidId('already-there', 'This person is on the list already');
    await this.record(db, by, customerId, id, 'added');
  }

  async changeRole({ db, id: customerId }: HeldCustomer, by: By, userId: string, role: MemberRole): Promise<void> {
    const person = await this.personOf(db, customerId, userId);
    if (person.role === role) return;
    await this.keepAManager(db, by, customerId, person.role);
    await db.update(members).set({ role }).where(isPerson(customerId, userId));
    await this.record(db, by, customerId, person.email ?? userId, 'changed', ['role']);
  }

  async remove({ db, id: customerId }: HeldCustomer, by: By, userId: string): Promise<void> {
    const person = await this.personOf(db, customerId, userId);
    await this.keepAManager(db, by, customerId, person.role);
    await db.delete(members).where(isPerson(customerId, userId));
    await this.record(db, by, customerId, person.email ?? userId, 'removed');
  }

  // Someone of another customer is as unknown as someone of none.
  private async personOf(db: Db, customerId: CustomerId, userId: string) {
    const [person] = await db
      .select({ role: members.role, email: members.email })
      .from(members)
      .where(isPerson(customerId, userId));
    if (!person) throw new NotifyError('not-found', 'not-found', 'There is no such person');
    return person;
  }

  // Before `person` stops being what they are. A customer's own people can't
  // leave it without a manager: nobody there could make a new one. We can.
  private async keepAManager(db: Db, { admin }: By, customerId: CustomerId, role: MemberRole): Promise<void> {
    if (admin.isOwner || role !== 'manager') return;
    const managers = and(eq(members.customerId, customerId), eq(members.role, 'manager'));
    if ((await db.$count(members, managers)) > 1) return;
    throw new NotifyError(
      'invalid',
      'last-manager',
      'Nobody else can change settings here. Let someone else do that first',
    );
  }

  private async record(
    db: Db,
    by: By,
    customerId: CustomerId,
    subject: string,
    action: 'added' | 'changed' | 'removed',
    fields?: string[],
  ): Promise<void> {
    await this.log.add(db, { ...by, customerId, subject, action, object: 'person', fields });
  }
}

// About the id in the body.
function invalidId(code: string, message: string): NotifyError {
  return new NotifyError('invalid', code, message, [{ path: 'id', message }]);
}

function isPerson(customerId: CustomerId, userId: string) {
  return and(eq(members.customerId, customerId), eq(members.userId, userId));
}
