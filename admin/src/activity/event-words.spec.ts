import { describe, expect, it } from 'vitest';
import type { FailedEvent } from '../../../service/src/admin/admin.contract.js';
import type { Outcome } from './act.js';
import { aboutEvents, outcomeText, retryNote } from './event-words.js';

const event = (changes: Partial<FailedEvent> = {}): FailedEvent => ({
  id: 'one',
  customerId: 'bistro',
  app: 'menuqr',
  type: 'order.ready',
  people: 12,
  publishedAt: '2026-12-30T10:00:00.000Z',
  failedAt: '2026-12-30T10:30:00.000Z',
  code: 'event-failed',
  retry: 'yes',
  ...changes,
});
const outcome = (changes: Partial<Outcome>): Outcome => ({
  done: 0,
  gone: 0,
  tooOld: 0,
  unknown: 0,
  untouched: 0,
  problem: null,
  ...changes,
});

describe('before the click', () => {
  it('says when phones stay quiet, and when it can only be discarded', () => {
    expect(retryNote(event())).toBeNull();
    expect(retryNote(event({ retry: 'no-push' }))).toContain('phones stay quiet');
    expect(retryNote(event({ retry: 'no' }))).toContain('can only be discarded');
  });

  it('names the events by their apps, unless there are many', () => {
    const of = (...apps: string[]) => aboutEvents(apps.map((app) => event({ app })));
    expect(of('menuqr')).toBe('1 event of menuqr');
    expect(of('termini', 'menuqr', 'menuqr')).toBe('3 events of menuqr and termini');
    expect(of('a', 'b', 'c', 'd')).toBe('4 events of 4 apps');
    expect(aboutEvents(Array.from({ length: 1240 }, () => event()))).toBe('1,240 events of menuqr');
  });
});

describe('after it', () => {
  it.each([
    ['retry', { done: 1 }, 0, 'good', /^The event is on its way again\. If it fails again, it comes back here\.$/],
    ['retry', { done: 1240 }, 0, 'good', /^1,240 events are on their way again\./],
    ['discard', { done: 1 }, 0, 'good', /^The event was discarded\.$/],
    ['discard', { done: 80 }, 0, 'good', /^80 events were discarded\.$/],
    // Someone else was faster. That is no error.
    ['retry', { gone: 1 }, 0, 'waiting', /^The event was already gone: .*someone else.*\.$/],
    ['retry', { gone: 1 }, 1, 'waiting', /^Something else is working on this event right now, so it was left alone\./],
    ['retry', { gone: 1 }, null, 'waiting', /^The event was already gone, or something else is working on it/],
    ['discard', { done: 78, gone: 2 }, 0, 'good', /^78 events were discarded\. 2 were already gone\.$/],
    ['discard', { done: 78, gone: 2 }, 1, 'good', /2 were already gone, or something else is working on them/],
    ['retry', { tooOld: 1 }, 0, 'waiting', /only meant for phones.*can only be discarded/],
    ['retry', { done: 5, tooOld: 2 }, 0, 'good', /^5 events are .* 2 are too old by now/],
  ] as const)('%s, %o, %s still there', (action, changes, stillThere, kind, text) => {
    const said = outcomeText(action, outcome(changes), stillThere);
    expect(said.kind).toBe(kind);
    expect(said.text).toMatch(text);
  });

  it('says what a failed step left: done, not known, and not touched', () => {
    const { kind, text } = outcomeText(
      'discard',
      outcome({ done: 500, unknown: 500, untouched: 240, problem: 'notify took too long to answer. Try again.' }),
      0,
    );
    expect(kind).toBe('bad');
    expect(text).toBe(
      'notify took too long to answer. Try again. 500 events were discarded. Whether another 500 were, is not known: the list shows what is left. 240 were not touched.',
    );
  });

  it('says of one event only what went wrong', () => {
    const refused = outcomeText('retry', outcome({ untouched: 1, problem: 'No.' }), 1);
    expect(refused.text).toBe('No. The event was not touched.');
    const lost = outcomeText('retry', outcome({ unknown: 1, problem: 'No answer.' }), 1);
    expect(lost.text).toBe('No answer. Whether it worked is not known: the list shows what is left.');
  });
});
