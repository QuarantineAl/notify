import { inArray, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { MemberRole } from '../admin/admin.contract.js';
import { NotifyError } from '../common/notify-error.js';

export type { MemberRole };

// see: anyone of the customer. manage: its managers. own: only notify's owner.
export type Right = 'see' | 'manage' | 'own';

declare const checked: unique symbol;
// A customer that this login may use. Only the guard makes one, so a method
// that takes it can't be given an id straight from a request.
export type CustomerId = string & { readonly [checked]: true };

export interface Membership {
  customerId: string;
  role: MemberRole;
}

// What a login may use: all customers, or its own. It comes from the token and
// the table members, never from the request.
export class Scope {
  static readonly everything = new Scope(null);

  static of(memberships: Membership[]): Scope {
    return new Scope(new Map(memberships.map(({ customerId, role }) => [customerId, role])));
  }

  // Null: the owner.
  private constructor(private readonly roles: ReadonlyMap<string, MemberRole> | null) {}

  get isOwner(): boolean {
    return this.roles === null;
  }

  // Null: all of them.
  get customerIds(): readonly string[] | null {
    return this.roles && [...this.roles.keys()];
  }

  allows(customerId: string, right: Right): boolean {
    if (!this.roles) return true;
    const role = this.roles.get(customerId);
    switch (right) {
      case 'see':
        return role !== undefined;
      case 'manage':
        return role === 'manager';
      case 'own':
        return false;
    }
  }

  // For a query's where. No customers: nothing.
  within(column: PgColumn): SQL | undefined {
    return this.roles ? inArray(column, [...this.roles.keys()]) : undefined;
  }
}

// One for a customer that doesn't exist and one that isn't theirs, so that
// nobody can tell them apart.
export function noSuchCustomer(): NotifyError {
  return new NotifyError('not-found', 'not-found', 'There is no such customer');
}
