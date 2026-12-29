import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';

interface DialogProps {
  title: string;
  // Also called for the Escape key.
  onClose: () => void;
  children: ReactNode;
}

// Open as long as it is rendered. The browser keeps the focus inside, and
// gives it back to where it was when the dialog closes.
export function Dialog({ title, onClose, children }: DialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  // Before the element goes away: only then does the focus go back.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      // The event comes a moment later, so it may be about an earlier opening.
      onClose={() => !dialog.current?.open && onClose()}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}
