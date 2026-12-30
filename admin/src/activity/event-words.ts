import type { FailedEvent } from '../../../service/src/admin/admin.contract.js';
import { counted, inWords, number, when } from '../words.js';
import type { Action, Outcome } from './act.js';

// How the page says what failed, and what became of it.

// What to know before pressing Retry, or null.
export function retryNote({ retry }: FailedEvent): string | null {
  switch (retry) {
    case 'yes':
      return null;
    case 'no-push':
      return 'It is more than an hour old, so phones stay quiet: Retry puts it only in the bell.';
    case 'no':
      return 'It was only meant for phones, and it is too old for that: it can only be discarded.';
  }
}

// The service says the time it failed for both when it no longer knows when the
// app sent it.
export function timesOf({ publishedAt, failedAt }: FailedEvent): string {
  if (publishedAt === failedAt) return `Failed ${when(failedAt)}`;
  return `Sent ${when(publishedAt)}, failed ${when(failedAt)}`;
}

// "3 events of menuqr and termini".
export function aboutEvents(events: FailedEvent[]): string {
  const apps = [...new Set(events.map(({ app }) => app))].toSorted();
  return `${counted(events.length, 'event', 'events')} of ${apps.length > 3 ? `${apps.length} apps` : inWords(apps)}`;
}

export interface Said {
  kind: 'good' | 'bad' | 'waiting';
  text: string;
}

const PAST: Record<Action, string> = { retry: 'sent again', discard: 'discarded' };

// `stillThere`: how many of them the list still shows. Null: it could not be
// read again.
export function outcomeText(action: Action, outcome: Outcome, stillThere: number | null): Said {
  const { done, gone, tooOld, unknown, untouched, problem } = outcome;
  const isOne = done + gone + tooOld + unknown + untouched === 1;
  const parts = [
    problem,
    done > 0 && doneText(action, done, isOne),
    gone > 0 && (isOne ? goneText(stillThere) : severalGone(gone, stillThere)),
    tooOld > 0 &&
      (isOne
        ? 'The event was only meant for phones, and it is too old for that by now. It can only be discarded.'
        : `${number(tooOld)} ${tooOld === 1 ? 'is' : 'are'} too old by now for phones, and meant for nothing else: only Discard is left.`),
    unknown > 0 &&
      (isOne
        ? 'Whether it worked is not known: the list shows what is left.'
        : `Whether ${done ? 'another ' : ''}${number(unknown)} ${unknown === 1 ? 'was' : 'were'}${done ? '' : ` ${PAST[action]}`}, is not known: the list shows what is left.`),
    untouched > 0 &&
      (isOne ? 'The event was not touched.' : `${number(untouched)} ${untouched === 1 ? 'was' : 'were'} not touched.`),
  ];
  return { kind: problem ? 'bad' : done ? 'good' : 'waiting', text: parts.filter(Boolean).join(' ') };
}

function doneText(action: Action, done: number, isOne: boolean): string {
  const events = isOne ? 'The event' : counted(done, 'event', 'events');
  if (action === 'discard') return `${events} ${done === 1 ? 'was' : 'were'} discarded.`;
  return done === 1
    ? `${events} is on its way again. If it fails again, it comes back here.`
    : `${events} are on their way again. What fails again comes back here.`;
}

// Not there any more, or held by something else at that moment: the service
// can't tell, but the list can.
function goneText(stillThere: number | null): string {
  if (stillThere === null) return 'The event was already gone, or something else is working on it right now.';
  return stillThere
    ? 'Something else is working on this event right now, so it was left alone. Try again in a moment.'
    : 'The event was already gone: someone else sent it again or discarded it, or its app took it back.';
}

function severalGone(gone: number, stillThere: number | null): string {
  const text = `${number(gone)} ${gone === 1 ? 'was' : 'were'} already gone`;
  return stillThere === 0
    ? `${text}.`
    : `${text}, or something else is working on ${gone === 1 ? 'it' : 'them'} right now.`;
}
