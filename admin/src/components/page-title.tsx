import { type ReactNode, type RefObject, useEffect } from 'react';
import { address } from '../address.js';

// Where the last title was shown. None yet: the browser has just loaded us.
let shownAt: string | null = null;

interface PageTitleProps {
  page: string;
  ref: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}

// The page's one h1. `page` names it in the browser's tab. Coming from
// another page the focus moves here, as it would if the page had been loaded,
// and also when the button that had it went with the title before.
export function PageTitle({ page, ref: title, children }: PageTitleProps) {
  useEffect(() => {
    document.title = `${page} - notify`;
  }, [page]);
  // Only when it appears: a new name alone leaves the focus where it is.
  useEffect(() => {
    const { path, form } = address.get();
    const here = `${path}#${form}`;
    const isLost = document.activeElement === document.body;
    if (shownAt !== null && (shownAt !== here || isLost)) title.current?.focus();
    shownAt = here;
  }, [title]);
  return (
    <h1 ref={title} tabIndex={-1}>
      {children}
    </h1>
  );
}
