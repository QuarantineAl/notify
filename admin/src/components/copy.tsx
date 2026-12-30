import { useState } from 'react';
import type { Result } from '../use-form.js';
import { Button } from './button.js';
import { FormResult } from './form-result.js';

// Something to send to someone else, and a button that copies it.
export function Copy({ text }: { text: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const copy = async () => {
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
