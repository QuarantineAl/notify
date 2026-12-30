import { createValue } from './value.js';

// Which page is open, in the browser's address and its history. After the #
// is which of a customer's forms is open, so that the back button closes it.
export type Path = '/' | '/history' | `/customers/${string}`;
export type Form =
  'new-app' | 'new-account' | 'new-person' | `app/${string}` | `account/${string}` | `person/${string}`;
export type Address = Path | `/customers/${string}#${Form}`;

export interface Place {
  path: Path;
  // Null for every page that isn't a customer's.
  customerId: string | null;
  // Without its #. Anything: it may be typed by hand.
  form: string;
}

export const pathOf = (customerId: string): `/customers/${string}` => `/customers/${customerId}`;
export const formOf = (customerId: string, form: Form): Address => `${pathOf(customerId)}#${form}`;

function read(): Place {
  const { pathname, hash } = window.location;
  const customerId = /^\/customers\/([\w-]+)/.exec(pathname)?.[1] ?? null;
  const path = customerId ? pathOf(customerId) : pathname.startsWith('/history') ? '/history' : '/';
  return { path, customerId, form: hash.slice(1) };
}

export const address = createValue<Place>(read());

window.addEventListener('popstate', () => address.set(read()));

// `replace`: instead of the page that is open, for a form that is done.
export function goTo(next: Address, { replace = false } = {}): void {
  if (replace) window.history.replaceState(null, '', next);
  else if (next !== `${window.location.pathname}${window.location.hash}`) window.history.pushState(null, '', next);
  window.scrollTo(0, 0);
  address.set(read());
}
