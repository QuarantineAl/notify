import type { ComponentProps } from 'react';
import { Icon } from './icon.js';

// The browser's own list, with our arrow: each browser puts its own somewhere
// else, and some of them against the edge.
export function Select(props: ComponentProps<'select'>) {
  return (
    <span className="select">
      <select {...props} />
      <Icon name="down" />
    </span>
  );
}
