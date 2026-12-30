import type { CustomerView, MemberRole, MeView, PersonView } from '../../service/src/admin/admin.contract.js';
import type { Reader } from '../../service/src/common/failures.js';

// What a login may do. It only decides what the page offers: the service
// refuses the rest anyway.
export interface Rights {
  // What only notify's owner may.
  own: boolean;
  // Accounts, what an app sends with, and people.
  manage: boolean;
  // Decides how a failure is explained.
  reader: Reader;
}

export function rightsOf(
  { owner, customers }: MeView,
  { id, removing }: Pick<CustomerView, 'id' | 'removing'>,
): Rights {
  const isManager = customers.some((one) => one.id === id && one.role === 'manager');
  const reader = owner ? 'team' : isManager ? 'manager' : 'viewer';
  if (removing) return { own: false, manage: false, reader };
  return { own: owner, manage: owner || isManager, reader };
}

// Of a customer that the service still names on a page with filters, so it is
// not being removed.
export const mayManage = (me: MeView, customerId: string): boolean =>
  rightsOf(me, { id: customerId, removing: false }).manage;

// Whether a list of customers fits what `mine` says. It doesn't once someone
// was put on a list, taken off one, or may do something else there.
export function agrees(mine: MeView, customers: CustomerView[]): boolean {
  // Only the owner is told the machine users.
  if (mine.owner) return customers.every(({ apps }) => apps.every(({ publisherId }) => publisherId !== null));
  const roleIn = ({ people }: CustomerView): MemberRole | undefined => people.find(({ id }) => id === mine.id)?.role;
  return (
    customers.length === mine.customers.length &&
    mine.customers.every(({ id, role }) => customers.some((one) => one.id === id && roleIn(one) === role))
  );
}

// Changes with everything someone may do. As the `key` of what is on the
// page: then nothing they may no longer see stays, no open form and no answer
// that is still on its way. Another name changes the order, but no right.
export const rightsKey = ({ id, owner, customers }: MeView): string =>
  JSON.stringify([id, owner, customers.map((one) => `${one.id} ${one.role}`).toSorted()]);

// A customer's own people can't leave it with nobody who can change settings.
// The owner of notify can.
export function isLastOne(me: MeView, { people }: CustomerView, person: PersonView): boolean {
  return !me.owner && person.role === 'manager' && people.filter(({ role }) => role === 'manager').length === 1;
}
