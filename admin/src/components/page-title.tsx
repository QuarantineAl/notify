import { type ReactNode, type RefObject, useEffect } from 'react';

// The page that was open before. None yet: the browser has just loaded us.
let before: string | null = null;

interface PageTitleProps {
  page: string;
  ref: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}

// The page's one h1. `page` names it in the browser's tab. Coming from
// another page the focus moves here, as it would if the page had been loaded.
export function PageTitle({ page, ref: title, children }: PageTitleProps) {
  useEffect(() => {
    document.title = `${page} - notify`;
    if (before !== null && before !== page) title.current?.focus();
    before = page;
  }, [page, title]);
  return (
    <h1 ref={title} tabIndex={-1}>
      {children}
    </h1>
  );
}
