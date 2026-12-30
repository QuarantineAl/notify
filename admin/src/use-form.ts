import { type FormEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ApiError, type FieldErrors } from './api.js';
import { messageOf } from './use-answer.js';

export interface Result {
  kind: 'good' | 'bad';
  text: string;
  // Only for a screen reader: everyone else sees it at the fields.
  unseen?: true;
}

// When the focus is already in the wrong field, going there says nothing.
const seeField = (what: string): Result => ({ kind: 'bad', text: `${what} See the marked field.`, unseen: true });

export interface FormState<Doing extends string> {
  ref: RefObject<HTMLFormElement | null>;
  // What it is working on, one thing at a time.
  doing: Doing | null;
  // How the last thing went. Null: nothing to say, or it has left the page.
  result: Result | null;
  // By the names of the fields.
  errors: FieldErrors;
  // False once the reader has gone to another page.
  isOpen: () => boolean;
  run: (what: Doing, work: () => Promise<Result | null>) => Promise<void>;
  // For onSubmit: `check` says what is wrong before anything is sent.
  submit: (what: Doing, check: () => FieldErrors, work: () => Promise<Result | null>) => (event: FormEvent) => void;
}

// What all forms have in common: they do one thing at a time, say how it
// went, and lead to the field that is wrong. `notDone`: what is said then, for a
// form that saves nothing.
export function useForm<Doing extends string>(notDone = 'Not saved.'): FormState<Doing> {
  const ref = useRef<HTMLFormElement>(null);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const isOpen = useCallback(() => open.current, []);

  const showErrors = (wrong: FieldErrors) => {
    // The messages have to be there when the focus arrives.
    flushSync(() => setErrors(wrong));
    const first = [...(ref.current?.elements ?? [])].find((field) => (field as HTMLInputElement).name in wrong);
    (first as HTMLElement | undefined)?.focus();
  };

  // It always ends with a result or a message.
  const run: FormState<Doing>['run'] = async (what, work) => {
    if (doing) return;
    setDoing(what);
    setResult(null);
    setErrors({});
    try {
      setResult(await work());
    } catch (error) {
      if (!isOpen()) return;
      const wrong = error instanceof ApiError ? error.fields : {};
      const names = Object.keys(wrong);
      // Shown at the fields. Only what has none is shown below.
      const hasNoField = !names.length || names.some((name) => !ref.current?.elements.namedItem(name));
      setResult(hasNoField ? { kind: 'bad', text: messageOf(error) } : seeField(notDone));
      showErrors(wrong);
    } finally {
      setDoing(null);
    }
  };

  const submit: FormState<Doing>['submit'] = (what, check, work) => (event) => {
    event.preventDefault();
    if (doing) return;
    const wrong = check();
    if (Object.keys(wrong).length) {
      // Taken out first: the same words again are read out only when new.
      flushSync(() => setResult(null));
      setResult(seeField(notDone));
      showErrors(wrong);
      return;
    }
    void run(what, work);
  };

  return { ref, doing, result, errors, isOpen, run, submit };
}
