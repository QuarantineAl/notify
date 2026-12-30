import { type RefObject, useLayoutEffect, useRef } from 'react';
import type { Answer } from '../use-answer.js';
import { Button } from './button.js';
import { Notice } from './notice.js';

interface AnswerProblemProps {
  answer: Answer<unknown>;
  // Of the page or section this is in.
  title: RefObject<HTMLHeadingElement | null>;
}

// What a page or a list shows until its data is there. With older data this
// goes above it.
export function AnswerProblem({ answer, title }: AnswerProblemProps) {
  if (!answer.problem) return answer.data ? null : <p className="panel pad mute">Loading…</p>;
  return (
    <div className="problem">
      <Notice kind="bad">
        {answer.problem}
        {answer.data !== null && ' This may be out of date.'}
      </Notice>
      <TryAgain answer={answer} title={title} />
    </div>
  );
}

// It goes away once it worked. The focus must not go with it.
function TryAgain({ answer, title }: AnswerProblemProps) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const mine = button.current;
    return () => {
      if (mine && document.activeElement === mine) title.current?.focus();
    };
  }, [title]);
  return (
    <Button ref={button} busy={answer.busy && 'Trying…'} onClick={() => void answer.reload()}>
      Try again
    </Button>
  );
}
