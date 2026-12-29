import { type ReactNode, useEffect, useRef } from 'react';

// The page that was open before. None yet: the browser has just loaded us.
let before: string | null = null;

// The page's one h1. `page` names it in the browser's tab. Coming from
// another page the focus moves here, as it would if the page had been loaded.
export function PageTitle({ page, children }: { page: string; children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${page} - notify`;
    if (before !== null && before !== page) title.current?.focus();
    before = page;
  }, [page]);
  return (
    <h1 ref={title} tabIndex={-1}>
      {children}
    </h1>
  );
}
