import { describe, expect, it, vi } from 'vitest';
import type { FailedEvent, FailedEventsDone, PostFailedEvents } from '../../../service/src/admin/admin.contract.js';
import { ApiError } from '../api.js';
import { act, LEFT, STEP } from './act.js';

const events = (number: number, customerId = 'bistro'): FailedEvent[] =>
  Array.from({ length: number }, (_, index) => ({
    id: `${customerId}-${index}`,
    customerId,
    app: 'menuqr',
    type: 'order.ready',
    people: 1,
    publishedAt: '2026-12-30T10:00:00.000Z',
    failedAt: '2026-12-30T10:30:00.000Z',
    code: 'event-failed',
    retry: 'yes',
    retryOnceOld: 'no-push',
  }));
const allDone = (_customer: string, { ids }: PostFailedEvents): Promise<FailedEventsDone> =>
  Promise.resolve({ done: ids.length, quiet: 0, gone: 0, tooOld: 0 });

describe('acting on failed events', () => {
  it('goes customer by customer, as many at a time as the service takes, and says how far it is', async () => {
    const post = vi.fn(allDone);
    const progress = vi.fn();
    const outcome = await act('retry', [...events(1), ...events(STEP + 1, 'salon'), ...events(2)], post, progress);
    expect(post.mock.calls.map(([customer, { action, ids }]) => [customer, action, ids.length])).toEqual([
      ['bistro', 'retry', 3],
      ['salon', 'retry', STEP],
      ['salon', 'retry', 1],
    ]);
    expect(progress.mock.calls.flat()).toEqual([3, STEP + 3, STEP + 4]);
    expect(outcome).toEqual({
      done: STEP + 4,
      quiet: 0,
      gone: 0,
      tooOld: 0,
      unknown: 0,
      untouched: 0,
      problem: null,
      isLeft: false,
    });
  });

  it('adds up what the service says', async () => {
    const answers = [
      { done: 1, quiet: 1, gone: 2, tooOld: 0 },
      { done: 0, quiet: 0, gone: 1, tooOld: 1 },
    ];
    const post = () => Promise.resolve(answers.shift()!);
    expect(await act('retry', [...events(3), ...events(2, 'salon')], post)).toMatchObject({
      done: 1,
      quiet: 1,
      gone: 3,
      tooOld: 1,
    });
  });

  // The service has refused it, so nothing of this step happened.
  it.each(['refused', 'not-allowed', 'not-found', 'login-ended', 'role-needed'] as const)(
    'stops at a step that is refused (%s), and that step was not done',
    async (kind) => {
      const post = vi.fn(allDone);
      post.mockImplementationOnce(allDone).mockRejectedValueOnce(new ApiError(kind, 'No.'));
      const outcome = await act('discard', [...events(2 * STEP), ...events(7, 'salon')], post);
      expect(post).toHaveBeenCalledTimes(2);
      expect(outcome).toMatchObject({ done: STEP, unknown: 0, untouched: STEP + 7 });
    },
  );

  // The answer is lost, not always what was asked.
  it.each(['too-slow', 'failed'] as const)('does not claim to know what became of a lost step (%s)', async (kind) => {
    const post = vi.fn(allDone).mockRejectedValueOnce(new ApiError(kind, 'No answer.'));
    expect(await act('retry', [...events(3), ...events(7, 'salon')], post)).toEqual({
      done: 0,
      quiet: 0,
      gone: 0,
      tooOld: 0,
      unknown: 3,
      untouched: 7,
      problem: 'No answer.',
      isLeft: false,
    });
  });

  it.each([
    ['the list is left', LEFT, true],
    ['the reader may do something else from now on', undefined, false],
  ])('starts no other step once %s, and counts the one under way', async (_why, reason, isLeft) => {
    const stop = new AbortController();
    const post = vi.fn((customer: string, body: PostFailedEvents) => {
      stop.abort(reason);
      return allDone(customer, body);
    });
    const outcome = await act('discard', events(STEP + 7), post, undefined, stop.signal);
    expect(post).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ done: STEP, untouched: 7, problem: null, isLeft });
  });

  it('a login that ended half way does not say that nothing was changed', async () => {
    const post = vi.fn(allDone);
    post
      .mockImplementationOnce(allDone)
      .mockRejectedValueOnce(new ApiError('login-ended', 'Your login has ended. Nothing was changed.'));
    expect((await act('retry', [...events(1), ...events(1, 'salon')], post)).problem).toBe('Your login has ended.');
  });
});
