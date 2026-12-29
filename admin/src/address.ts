import { createValue } from './value.js';

// Which page is open, in the browser's address and its history.
export type Path = '/' | '/settings';

const current = (): Path => (window.location.pathname.startsWith('/settings') ? '/settings' : '/');

export const path = createValue<Path>(current());
window.addEventListener('popstate', () => path.set(current()));

export function goTo(next: Path): void {
  if (next !== path.get()) window.history.pushState(null, '', next);
  path.set(next);
  window.scrollTo(0, 0);
}
