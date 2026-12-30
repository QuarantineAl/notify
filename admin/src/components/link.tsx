import type { ComponentProps, MouseEvent } from 'react';
import { type Address, goTo } from '../address.js';

// To another page of this app, without loading everything again.
export function Link({ href, ...rest }: ComponentProps<'a'> & { href: Address }) {
  const follow = (event: MouseEvent) => {
    // A new tab or window is the browser's own business.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    goTo(href);
  };
  return <a {...rest} href={href} onClick={follow} />;
}
