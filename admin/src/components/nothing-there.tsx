import type { Gone } from '../filters.js';
import { Button } from './button.js';

export const GONE: Record<Gone, string> = {
  customer: 'There is no such customer',
  app: 'There is no such app',
  type: 'There is no such type',
};

// For filters that name something that isn't there. Never zeros: they would
// look like numbers.
export function NothingThere({ gone, isOwner, onShowAll }: { gone: Gone; isOwner: boolean; onShowAll: () => void }) {
  return (
    <div className="panel pad headline">
      <h2>{GONE[gone]}</h2>
      <p>
        The address may be incomplete or old{isOwner ? '' : ", or it is of something you can't see"}. Choose something
        else above, or look at everything.
      </p>
      <Button look="main" onClick={onShowAll}>
        Show everything
      </Button>
    </div>
  );
}
