import type { Result } from '../use-form.js';
import { Notice } from './notice.js';

// How it went, or what it is waiting for. Always there, so that a screen
// reader hears what is put into it.
export function FormResult({ result, waiting }: { result: Result | null; waiting?: string | false }) {
  return (
    <div role="status">
      {waiting && <Notice kind="waiting">{waiting}</Notice>}
      {result?.unseen && <p className="unseen">{result.text}</p>}
      {result && !result.unseen && <Notice kind={result.kind}>{result.text}</Notice>}
    </div>
  );
}
