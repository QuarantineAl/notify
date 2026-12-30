import { describe, expect, it } from 'vitest';
import type { FailedEvent } from '../../../service/src/admin/admin.contract.js';
import type { Outcome } from './act.js';
import { aboutEvents, keptText, outcomeText, retryAt, retryNote } from './event-words.js';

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
  retryOnceOld: 'no-push',
  ...changes,
});
const outcome = (changes: Partial<Outcome>): Outcome => ({
  done: 0,
  quiet: 0,
  gone: 0,
  tooOld: 0,
  unknown: 0,
  untouched: 0,
  problem: null,
  isLeft: false,
  ...changes,
});

describe('before the click', () => {
  it('says when phones stay quiet, and when it can only be discarded', () => {
    expect(retryNote(event())).toBeNull();
    expect(retryNote(event({ retry: 'no-push' }))).toBe('Phones stay quiet: it is more than an hour old');
    expect(retryNote(event({ retry: 'no' }))).toContain('can only be discarded');
  });

  it('knows by itself when the hour is over', () => {
    const [before, after] = ['2026-12-30T11:00:00.000Z', '2026-12-30T11:00:00.001Z'].map((at) => Date.parse(at));
    expect(retryAt(event(), before!)).toBe('yes');
    expect(retryAt(event(), after!)).toBe('no-push');
    expect(retryAt(event({ retryOnceOld: 'no' }), after!)).toBe('no');
    // Never for phones.
    expect(retryAt(event({ retryOnceOld: 'yes' }), after!)).toBe('yes');
    // What the service says already stays.
    expect(retryAt(event({ retry: 'no-push' }), before!)).toBe('no-push');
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
    // One can be held on a page that isn't open, so nothing more is known.
    [
      'discard',
      { done: 78, gone: 2 },
      0,
      'good',
      /^78 events were discarded\. 2 were already handled, or are being handled right now\.$/,
    ],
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

  it('says how many phones stay quiet only when that is not what was said before', () => {
    const text = (changes: Partial<Outcome>, before: number) => outcomeText('retry', outcome(changes), 0, before).text;
    expect(text({ done: 1, quiet: 1 }, 1)).toBe(
      'The event is on its way again. If it fails again, it comes back here.',
    );
    expect(text({ done: 1, quiet: 1 }, 0)).toContain('but phones stay quiet: it is more than an hour old by now.');
    expect(text({ done: 1 }, 1)).toContain('Phones get it too: it is not an hour old yet.');
    expect(text({ done: 9, quiet: 4 }, 4)).not.toContain('hones');
    expect(text({ done: 9, quiet: 5 }, 4)).toContain(
      'Phones stay quiet for 5 of them, which are more than an hour old.',
    );
    // Not of all nine: some can be meant only for the bell.
    expect(text({ done: 9 }, 4)).toContain('Phones get 4 of them after all, which are not an hour old yet.');
    expect(text({ done: 9 }, 1)).toContain('Phones get 1 of them after all, which is not an hour old yet.');
    // The bell and the daily email get it as always.
    expect(text({ done: 9, quiet: 5 }, 4)).not.toContain('only');
    expect(text({ gone: 1 }, 1)).not.toContain('hones');
  });

  it('does not compare the phones when some events were not sent again', () => {
    const text = (changes: Partial<Outcome>) => outcomeText('retry', outcome(changes), 0, 4).text;
    expect(text({ done: 5, gone: 4 })).not.toContain('hones');
    expect(text({ done: 5, quiet: 1, untouched: 4 })).not.toContain('hones');
    expect(text({ done: 5, quiet: 1, unknown: 4 })).not.toContain('hones');
    // One that was too old was never one of the quiet ones.
    expect(text({ done: 5, quiet: 5, tooOld: 4 })).toContain('Phones stay quiet for 5 of them');
  });

  it('is said on another page with what it was about', () => {
    const kept = (events: FailedEvent[], changes: Partial<Outcome>) => keptText('retry', events, outcome(changes), 0);
    expect(kept([event()], { done: 1 })).toEqual({
      kind: 'good',
      text: 'Retry, order.ready of menuqr: The event is on its way again. If it fails again, it comes back in Activity.',
    });
    expect(kept([event(), event()], { done: 1, untouched: 1, isLeft: true }).text).toBe(
      'Retry, 2 events of menuqr: 1 event is on its way again. If it fails again, it comes back in Activity. 1 was not touched, because you left the list.',
    );
    expect(kept([event()], { unknown: 1, problem: 'No answer.' }).text).toContain(
      'the list in Activity shows what is left',
    );
  });

  it('says of one event only what went wrong', () => {
    const refused = outcomeText('retry', outcome({ untouched: 1, problem: 'No.' }), 1);
    expect(refused.text).toBe('No. The event was not touched.');
    const lost = outcomeText('retry', outcome({ unknown: 1, problem: 'No answer.' }), 1);
    expect(lost.text).toBe('No answer. Whether it worked is not known: the list shows what is left.');
  });
});
