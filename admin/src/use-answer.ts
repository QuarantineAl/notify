import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, loginHasEnded } from './api.js';

export interface Answer<T> {
  // Stays when a later request fails.
  data: T | null;
  // What went wrong with the last request, for the reader.
  problem: string | null;
  busy: boolean;
  // Asks again, and ends when the newest answer is there. False when that failed.
  reload: () => Promise<boolean>;
}

// What the service answers to `ask`, which must stay the same function. With
// `everyMs` it is asked again and again while the page can be seen.
export function useAnswer<T>(ask: (signal: AbortSignal) => Promise<T>, everyMs?: number): Answer<T> {
  const [state, setState] = useState<Pick<Answer<T>, 'data' | 'problem' | 'busy'>>({
    data: null,
    problem: null,
    busy: true,
  });
  const newest = useRef<{ request: AbortController; done: Promise<boolean> }>(null);

  const reload = useCallback(() => {
    newest.current?.request.abort();
    const request = new AbortController();
    // Overtaken: whoever waits goes on with the newer one. Null: the page is left.
    const overtaken = () => newest.current?.done ?? false;
    const load = async () => {
      try {
        const data = await ask(request.signal);
        if (request.signal.aborted) return overtaken();
        setState({ data, problem: null, busy: false });
        return true;
      } catch (error) {
        if (request.signal.aborted) return overtaken();
        setState((old) => ({ ...old, problem: messageOf(error), busy: false }));
        return false;
      }
    };
    setState((old) => ({ ...old, busy: true }));
    const done = load();
    newest.current = { request, done };
    return done;
  }, [ask]);

  useEffect(() => {
    void reload();
    return () => {
      newest.current?.request.abort();
      newest.current = null;
    };
  }, [reload]);

  useEffect(() => {
    if (!everyMs) return;
    const refresh = () => {
      // Without a login the message would come back each time.
      if (document.visibilityState === 'visible' && !loginHasEnded()) void reload();
    };
    const timer = setInterval(refresh, everyMs);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload, everyMs]);

  return { ...state, reload };
}

// Anything but an ApiError is a mistake in this page.
export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  console.error(error);
  return 'This page made a mistake. Load it again.';
}
