import { createValue } from './value.js';

// Which page is open, and which part of it was asked for, in the browser's
// address and its history.
export type Path = '/' | '/settings';
export type Address = Path | '/settings#email' | '/settings#push';

const currentPath = (): Path => (window.location.pathname.startsWith('/settings') ? '/settings' : '/');

export const path = createValue<Path>(currentPath());
// With its #, or empty.
export const part = createValue<string>(window.location.hash);

const read = () => {
  part.set(window.location.hash);
  path.set(currentPath());
};
window.addEventListener('popstate', read);

export function goTo(next: Address): void {
  if (next !== `${path.get()}${part.get()}`) window.history.pushState(null, '', next);
  // First, since a part of a page may scroll to itself.
  window.scrollTo(0, 0);
  read();
}
