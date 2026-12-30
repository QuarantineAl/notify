import type { Channel, DashboardView } from '../../service/src/admin/admin.contract.js';

// What the numbers are of. It is in the address, so that a view can be
// bookmarked and the back button works.
export interface Filters {
  days: Days;
  // An id.
  customer?: string;
  app?: string;
  channel?: Channel;
  // Only together with its app: two apps can have a type of the same name.
  type?: string;
}
export type Days = 7 | 30 | 90;
export type Choices = DashboardView['choices'];
// Those that mean something for a failed event: it is of no channel, and the
// list has all there are.
export type EventFilters = Pick<Filters, 'customer' | 'app' | 'type'>;

export const PERIODS: Days[] = [7, 30, 90];
const USUAL: Days = 30;

// What a name can be at all, as in the service's admin.contract.ts. Copied: the
// page would need zod for the original. filters.spec.ts compares them.
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const APP = /^[a-z][a-z0-9-]{0,62}$/;
const TYPE = /^(?=.{1,100}$)[a-z0-9]+([._-][a-z0-9]+)*$/;

// Anybody can write into the address: what can't be is left out.
export function readFilters(search: string): Filters {
  const query = new URLSearchParams(search);
  const matching = (name: string, pattern: RegExp) => {
    const value = query.get(name) ?? '';
    return pattern.test(value) ? value : undefined;
  };
  const customer = query.get('customer')?.toLowerCase() ?? '';
  const channel = query.get('channel');
  return tidy({
    days: PERIODS.find((days) => String(days) === query.get('days')) ?? USUAL,
    customer: ID.test(customer) ? customer : undefined,
    app: matching('app', APP),
    channel: channel === 'push' || channel === 'email' ? channel : undefined,
    type: matching('type', TYPE),
  });
}

// With its question mark, or empty when everything is as usual.
export function writeFilters({ days, customer, app, channel, type }: Filters): '' | `?${string}` {
  const query = new URLSearchParams();
  if (days !== USUAL) query.set('days', String(days));
  for (const [name, value] of Object.entries({ customer, app, channel, type })) if (value) query.set(name, value);
  return query.size ? `?${query.toString()}` : '';
}

export const inEvents = ({ customer, app, type }: Filters): EventFilters => ({
  ...(customer && { customer }),
  ...(app && { app }),
  ...(type && { type }),
});

// The others, which only the dashboard shows.
export const withoutEvents = ({ days, channel }: Filters): Filters => tidy({ days, channel });

// The filters after a choice. What doesn't go together with it is dropped.
export function changeFilters(filters: Filters, change: Partial<Filters>, { apps }: Choices): Filters {
  const next = { ...filters, ...change };
  const isOfAnother = apps.some(({ app, customerId }) => app === next.app && customerId !== next.customer);
  if (change.customer && isOfAnother) next.app = undefined;
  if (next.app !== filters.app) next.type = undefined;
  if (change.type && next.channel === 'email') next.channel = undefined;
  return tidy(next);
}

export type Gone = 'customer' | 'app' | 'type';

// For filters that name something the service doesn't find: what that is, and
// the filters without it. `choices`: of an answer without them.
export function knownFilters(filters: Filters, { customers, apps }: Choices): { gone: Gone; kept: Filters } {
  const { customer, app } = filters;
  if (customer && !customers.some(({ id }) => id === customer)) {
    return { gone: 'customer', kept: tidy({ ...filters, customer: undefined }) };
  }
  if (app && !apps.some((one) => one.app === app && (!customer || one.customerId === customer))) {
    return { gone: 'app', kept: tidy({ ...filters, app: undefined }) };
  }
  return { gone: 'type', kept: tidy({ ...filters, type: undefined }) };
}

// Without what is empty, and without a type that has no app or is of the
// emails: a daily email holds several types.
function tidy({ days, customer, app, channel, type }: Filters): Filters {
  return {
    days,
    ...(customer && { customer }),
    ...(app && { app }),
    ...(channel && { channel }),
    ...(type && app && channel !== 'email' && { type }),
  };
}
