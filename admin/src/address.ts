import type { MeView } from '../../service/src/admin/admin.contract.js';
import { readFilters, withoutEvents, writeFilters } from './filters.js';
import { createValue } from './value.js';

// Which page is open, in the browser's address and its history. After the #
// is which of a customer's forms is open, so that the back button closes it.
// `/`: the dashboard. `/customers`: the list, for notify's owner. `/settings`:
// the same for a customer's own people.
export type Path = Filtered | '/history' | List | `/customers/${string}`;
// The pages with filters.
export type Filtered = '/' | '/activity';
type List = '/customers' | '/settings';
export type Form =
  'new-app' | 'new-account' | 'new-person' | `app/${string}` | `account/${string}` | `person/${string}`;
export type Address = Path | `${Filtered}?${string}` | `/customers/${string}#${Form}`;

export interface Place {
  path: Path;
  // Null for every page that isn't a customer's.
  customerId: string | null;
  // The filters (filters.ts) of a page that has some, with the question mark.
  // Anything: it may be typed by hand.
  search: string;
  // Without its #. Anything: it may be typed by hand.
  form: string;
}

export const listFor = ({ owner }: MeView): List => (owner ? '/customers' : '/settings');
export const pathOf = (customerId: string): `/customers/${string}` => `/customers/${customerId}`;
export const formOf = (customerId: string, form: Form): Address => `${pathOf(customerId)}#${form}`;

const isFiltered = (path: Path): path is Filtered => path === '/' || path === '/activity';

// Where the menu leads. The two pages with filters pass them on to each other.
// The link of the page that is open clears what is seen there: Activity doesn't
// show the days and the channel, so there they stay.
export function navAddress(href: Path, { path, search }: Place): Address {
  if (!isFiltered(href) || !isFiltered(path)) return href;
  const filters = readFilters(search);
  if (href !== path) return `${href}${writeFilters(filters)}`;
  return href === '/' ? href : `${href}${writeFilters(withoutEvents(filters))}`;
}

const PAGES = ['/activity', '/history', '/customers', '/settings'] as const;

function read(): Place {
  const { pathname, search, hash } = window.location;
  const customerId = /^\/customers\/([\w-]+)/.exec(pathname)?.[1] ?? null;
  const path = customerId ? pathOf(customerId) : (PAGES.find((page) => pathname.startsWith(page)) ?? '/');
  return { path, customerId, search: isFiltered(path) ? search : '', form: hash.slice(1) };
}

export const address = createValue<Place>(read());

window.addEventListener('popstate', () => address.set(read()));

// `replace`: instead of the page that is open, for a form that is done.
// `stay`: it is still the same page, so it doesn't scroll to its top.
export function goTo(next: Address, { replace = false, stay = false } = {}): void {
  const { pathname, search, hash } = window.location;
  if (replace) window.history.replaceState(null, '', next);
  else if (next !== `${pathname}${search}${hash}`) window.history.pushState(null, '', next);
  if (!stay) window.scrollTo(0, 0);
  address.set(read());
}
