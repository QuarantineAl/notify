import { type ReactNode, useId } from 'react';
import { Icon } from './icon.js';

// Something is broken: what, why, and the way to where it is repaired.
export function Alert({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="alert" aria-labelledby={id}>
      <h2 id={id}>
        <Icon name="bad" />
        {title}
      </h2>
      {children}
    </section>
  );
}
