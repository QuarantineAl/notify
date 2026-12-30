import type { FailedEvent, FailedEventsDone, PostFailedEvents } from '../../../service/src/admin/admin.contract.js';
import { ApiError, LOGIN_ENDED } from '../api.js';
import { messageOf } from '../use-answer.js';

export type Action = PostFailedEvents['action'];

// How many the service takes at a time, of one customer.
export const STEP = 500;

export interface Outcome extends FailedEventsDone {
  // Asked for, but the answer was lost.
  unknown: number;
  // Not done: their step was refused, or never asked for.
  untouched: number;
  // For the reader: why it stopped half way. Null: it didn't.
  problem: string | null;
  // The reader left the list before the last step.
  isLeft: boolean;
}

type Post = (customerId: string, body: PostFailedEvents) => Promise<FailedEventsDone>;

// Why it is stopped, when that is because the reader left the list.
export const LEFT = 'left';

// Sends the events again or discards them, step by step, and stops at the first
// step that fails, or once `stop` says so. `onProgress`: how
// many were asked for and answered.
export async function act(
  action: Action,
  events: FailedEvent[],
  post: Post,
  onProgress: (finished: number) => void = () => {},
  stop?: AbortSignal,
): Promise<Outcome> {
  const outcome: Outcome = {
    done: 0,
    quiet: 0,
    gone: 0,
    tooOld: 0,
    unknown: 0,
    untouched: events.length,
    problem: null,
    isLeft: false,
  };
  for (const { customerId, ids } of stepsOf(events)) {
    if (stop?.aborted) return { ...outcome, isLeft: stop.reason === LEFT };
    try {
      const { done, quiet, gone, tooOld } = await post(customerId, { action, ids });
      outcome.done += done;
      outcome.quiet += quiet;
      outcome.gone += gone;
      outcome.tooOld += tooOld;
      outcome.untouched -= ids.length;
    } catch (error) {
      if (!isRefusal(error)) {
        outcome.unknown = ids.length;
        outcome.untouched -= ids.length;
      }
      return { ...outcome, problem: whyOf(error) };
    }
    onProgress(events.length - outcome.untouched);
  }
  return outcome;
}

function stepsOf(events: FailedEvent[]): { customerId: string; ids: string[] }[] {
  const byCustomer = new Map<string, string[]>();
  for (const { customerId, id } of events) byCustomer.set(customerId, [...(byCustomer.get(customerId) ?? []), id]);
  return [...byCustomer].flatMap(([customerId, ids]) =>
    Array.from({ length: Math.ceil(ids.length / STEP) }, (_, step) => ({
      customerId,
      ids: ids.slice(step * STEP, (step + 1) * STEP),
    })),
  );
}

// The service, or the login before it, said no. After anything else it may have
// been done all the same.
const isRefusal = (error: unknown): boolean =>
  error instanceof ApiError && error.kind !== 'too-slow' && error.kind !== 'failed';

// The usual message says that nothing was changed, but steps before it were.
const whyOf = (error: unknown): string =>
  error instanceof ApiError && error.kind === 'login-ended' ? LOGIN_ENDED : messageOf(error);
