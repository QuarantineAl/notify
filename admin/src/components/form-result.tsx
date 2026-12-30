import type { ReactNode } from 'react';
import type { Result } from '../use-form.js';
import { Notice } from './notice.js';

interface FormResultProps {
  result: Result | null;
  waiting?: string | false;
  // More to say than one sentence.
  children?: ReactNode;
}

// How it went, or what it is waiting for. Always there, so that a screen
// reader hears what is put into it.
export function FormResult({ result, waiting, children }: FormResultProps) {
  return (
    <div role="status">
      {waiting && <Notice kind="waiting">{waiting}</Notice>}
      {result?.unseen && <p className="unseen">{result.text}</p>}
      {result && !result.unseen && <Notice kind={result.kind}>{result.text}</Notice>}
      {children}
    </div>
  );
}
