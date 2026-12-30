import type { Address } from '../address.js';
import { Button } from './button.js';
import { Link } from './link.js';

// Leaves a form. Not while it saves: that can't be taken back.
export function Cancel({ href, disabled }: { href: Address; disabled: boolean }) {
  if (disabled) {
    return (
      <Button look="quiet" disabled>
        Cancel
      </Button>
    );
  }
  return (
    <Link className="button quiet" href={href}>
      Cancel
    </Link>
  );
}
