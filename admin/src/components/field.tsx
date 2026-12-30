import { type ReactNode, useId } from 'react';

interface Control {
  id: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

interface FieldProps {
  label: string;
  hint?: string | false;
  error?: string;
  // The input or select, with what ties it to its label and messages.
  children: (control: Control) => ReactNode;
}

export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  // One message at a time: an error says more than the hint.
  const message = error || hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': message ? `${id}-message` : undefined,
      })}
      {message && (
        <p id={`${id}-message`} className={error ? 'small bad' : 'small'}>
          {message}
        </p>
      )}
    </div>
  );
}
