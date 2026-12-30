import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api.js';

export interface Answer<T> {
  // Stays when a later request fails.
  data: T | null;
  // What went wrong with the last request, for the reader.
  problem: string | null;
  busy: boolean;
  // Asks again. False when that failed.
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
  const running = useRef<AbortController>(null);

  const reload = useCallback(async () => {
    running.current?.abort();
    const mine = new AbortController();
    running.current = mine;
    setState((old) => ({ ...old, busy: true }));
    try {
      const data = await ask(mine.signal);
      if (mine.signal.aborted) return false;
      setState({ data, problem: null, busy: false });
      return true;
    } catch (error) {
      if (!mine.signal.aborted) setState((old) => ({ ...old, problem: messageOf(error), busy: false }));
      return false;
    }
  }, [ask]);

  useEffect(() => {
    void reload();
    return () => running.current?.abort();
  }, [reload]);

  useEffect(() => {
    if (!everyMs) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload();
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
