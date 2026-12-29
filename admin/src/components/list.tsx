import type { ReactNode, Ref } from 'react';

interface ListProps {
  columns?: boolean;
  ref?: Ref<HTMLUListElement>;
  children: ReactNode;
}

// The one pattern for rows: channels and history. Each child is an <li>.
export function List({ columns = false, ref, children }: ListProps) {
  return (
    <ul ref={ref} className={columns ? 'panel list columns' : 'panel list'}>
      {children}
    </ul>
  );
}
