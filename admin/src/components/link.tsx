import type { ComponentProps, MouseEvent } from 'react';
import { type Address, goTo } from '../address.js';

// To another page of this app, without loading everything again.
// `onGo`: in place of just going there.
export function Link({ href, onGo, ...rest }: ComponentProps<'a'> & { href: Address; onGo?: () => void }) {
  const follow = (event: MouseEvent) => {
    // A new tab or window is the browser's own business.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (onGo) onGo();
    else goTo(href);
  };
  return <a {...rest} href={href} onClick={follow} />;
}
