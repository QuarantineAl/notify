import type { ComponentProps } from 'react';

interface ButtonProps extends ComponentProps<'button'> {
  look?: 'main' | 'quiet';
  // What it says while it works, and then it can't be pressed.
  busy?: string | false | null;
}

// While it works it keeps the focus, which a `disabled` button would lose.
export function Button({ look, busy, type = 'button', onClick, children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={look ? `button ${look}` : 'button'}
      aria-disabled={busy ? true : undefined}
      onClick={busy ? (event) => event.preventDefault() : onClick}
    >
      {busy || children}
    </button>
  );
}
