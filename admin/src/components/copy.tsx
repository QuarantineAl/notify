import { useState } from 'react';
import { flushSync } from 'react-dom';
import type { Result } from '../use-form.js';
import { Button } from './button.js';
import { FormResult } from './form-result.js';

// Something to send to someone else, and a button that copies it.
export function Copy({ text }: { text: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const copy = async () => {
    // Taken out first: the same words again are read out only when new.
    flushSync(() => setResult(null));
    try {
      await navigator.clipboard.writeText(text);
      setResult({ kind: 'good', text: 'Copied.' });
    } catch {
      // The browser may not allow it.
      setResult({ kind: 'bad', text: 'It could not be copied. Select the id and copy it yourself.' });
    }
  };
  return (
    <>
      <div className="copy">
        <code>{text}</code>
        <Button onClick={() => void copy()}>Copy</Button>
      </div>
      <FormResult result={result} />
    </>
  );
}
