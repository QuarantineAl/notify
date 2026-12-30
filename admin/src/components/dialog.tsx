import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';

interface DialogProps {
  title: string;
  // Also called for the Escape key.
  onClose: () => void;
  // While it works on something that can't be taken back.
  locked?: boolean;
  // Opens with the focus on its title, not on its first button: the key that
  // opened it, held a moment too long, would press that too.
  calm?: boolean;
  children: ReactNode;
}

// Open as long as it is rendered. The browser keeps the focus inside, and
// gives it back to where it was when the dialog closes.
export function Dialog({ title, onClose, locked = false, calm = false, children }: DialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Before the element goes away: only then does the focus go back.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    if (calm) heading.current?.focus();
    return () => element?.close();
  }, [calm]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      // Both: `cancel` can be refused only once, and a phone's back has no key.
      onKeyDown={(event) => locked && event.key === 'Escape' && event.preventDefault()}
      onCancel={(event) => locked && event.preventDefault()}
      // The event comes a moment later, so it may be about an earlier opening.
      onClose={() => !dialog.current?.open && onClose()}
    >
      <h2 id={id} ref={heading} tabIndex={calm ? -1 : undefined}>
        {title}
      </h2>
      {children}
    </dialog>
  );
}
