import type { ReactNode } from 'react';
import { Icon } from './icon.js';

// How something went, or what to know before going on.
export function Notice({ kind, children }: { kind: 'good' | 'bad' | 'waiting'; children: ReactNode }) {
  return (
    <div className={`notice ${kind}`}>
      <Icon name={kind} />
      <p>{children}</p>
    </div>
  );
}
