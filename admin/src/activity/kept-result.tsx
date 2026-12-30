import { useEffect } from 'react';
import type { MeView } from '../../../service/src/admin/admin.contract.js';
import { Button } from '../components/button.js';
import { Notice } from '../components/notice.js';
import { useValue } from '../value.js';
import { kept } from './work.js';

// On every page: what became of an action on failed events after its list was
// left. Until it is closed or the next action starts.
export function KeptResult({ me }: { me: MeView | null }) {
  const result = useValue(kept);
  const isOfAnother = result !== null && me !== null && result.by !== me.id;
  // Someone else has signed in. It doesn't come back with the first one either.
  useEffect(() => {
    if (isOfAnother) kept.set(null);
  }, [isOfAnother]);
  const close = () => {
    kept.set(null);
    // The button goes away. Every page has one title.
    document.querySelector<HTMLElement>('main h1')?.focus();
  };
  return (
    // Always there, so that a screen reader hears what is put into it.
    <div role="status" className="kept">
      {result && result.by === me?.id && (
        <div>
          <Notice kind={result.said.kind}>{result.said.text}</Notice>
          <Button onClick={close}>Close</Button>
        </div>
      )}
    </div>
  );
}
