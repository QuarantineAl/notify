import { useCallback, useEffect, useRef, useState } from 'react';
import { access, ApiError, LOGIN_ENDED, loginHasEnded } from './api.js';
import { useValue } from './value.js';

export interface Answer<T> {
  // Stays when a later request fails.
  data: T | null;
  // For the reader: what went wrong with the last request, or why there is none.
  problem: string | null;
  busy: boolean;
  // Asks again, and ends when the newest answer is there. False when that failed.
  reload: (inBackground?: boolean) => Promise<boolean>;
}

// What the service answers to `ask`, which must stay the same function. With
// `pause` it is asked again and again while the page can be seen, after as
// many milliseconds as that says for the newest answer.
export function useAnswer<T>(
  ask: (signal: AbortSignal, inBackground: boolean) => Promise<T>,
  pause?: (data: T | null) => number | undefined,
): Answer<T> {
  const [state, setState] = useState<Pick<Answer<T>, 'data' | 'problem' | 'busy'>>({
    data: null,
    problem: null,
    busy: true,
  });
  const everyMs = pause?.(state.data);
  const newest = useRef<{ request: AbortController; done: Promise<boolean> }>(null);

  const reload = useCallback(
    (inBackground = false) => {
      newest.current?.request.abort();
      const request = new AbortController();
      // Overtaken: whoever waits goes on with the newer one. Null: the page is left.
      const overtaken = () => newest.current?.done ?? false;
      const load = async () => {
        try {
          const data = await ask(request.signal, inBackground);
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
    },
    [ask],
  );

  useEffect(() => {
    void reload();
    return () => {
      newest.current?.request.abort();
      newest.current = null;
    };
  }, [reload]);

  useEffect(() => {
    if (!everyMs) return;
    const isSeen = () => document.visibilityState === 'visible';
    // Without a login there is nothing new to get.
    const refresh = () => {
      if (isSeen() && !loginHasEnded()) void reload(true);
    };
    // Also without one: the reader may have signed in again in another tab.
    const comeBack = () => {
      if (isSeen()) void reload(true);
    };
    const timer = setInterval(refresh, everyMs);
    document.addEventListener('visibilitychange', comeBack);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', comeBack);
    };
  }, [reload, everyMs]);

  // Any request can find that the login has ended, and then this one is no
  // longer asked again.
  useValue(access);
  const isStopped = everyMs !== undefined && loginHasEnded();
  return { ...state, problem: state.problem ?? (isStopped ? LOGIN_ENDED : null), reload };
}

// Anything but an ApiError is a mistake in this page.
export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  console.error(error);
  return 'This page made a mistake. Load it again.';
}
