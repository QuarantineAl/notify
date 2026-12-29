import type { ReactNode } from 'react';

// The one pattern for rows: channels and history. Each child is an <li>.
export function List({ columns = false, children }: { columns?: boolean; children: ReactNode }) {
  return <ul className={columns ? 'panel list columns' : 'panel list'}>{children}</ul>;
}
