import type { FailedEvent, Retry } from '../../../service/src/admin/admin.contract.js';
import { isOldNews } from '../../../service/src/common/retry.js';
import { capital, counted, inWords, number, when } from '../words.js';
import type { Action, Outcome } from './act.js';

// How the page says what failed, and what became of it.

// What a Retry would do at `now`. The answer of the service gets old while it
// is on the page.
export function retryAt({ retry, retryOnceOld, publishedAt }: FailedEvent, now: number): Retry {
  return retry === 'yes' && isOldNews(new Date(publishedAt), now) ? retryOnceOld : retry;
}

// What to know before pressing Retry, or null.
export function retryNote({ retry }: FailedEvent): string | null {
  switch (retry) {
    case 'yes':
      return null;
    case 'no-push':
      return 'Phones stay quiet: it is more than an hour old';
    case 'no':
      return 'Only meant for phones, and too old for that: it can only be discarded';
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

// On the page with the list. `stillThere`: how many of them it still shows, null
// when it could not be read again. `quietBefore`: for how many the page said
// that phones stay quiet.
export function outcomeText(action: Action, outcome: Outcome, stillThere: number | null, quietBefore = 0): Said {
  return said(action, outcome, { stillThere, quietBefore, isHere: true });
}

// On any other page, so with what it was about.
export function keptText(action: Action, asked: FailedEvent[], outcome: Outcome, quietBefore: number): Said {
  const { kind, text } = said(action, outcome, { stillThere: null, quietBefore, isHere: false });
  const [first] = asked;
  const what = first && asked.length === 1 ? `${first.type} of ${first.app}` : aboutEvents(asked);
  return { kind, text: `${capital(action)}, ${what}: ${text}` };
}

interface Around {
  stillThere: number | null;
  quietBefore: number;
  // The list is on the same page.
  isHere: boolean;
}

function said(action: Action, outcome: Outcome, { stillThere, quietBefore, isHere }: Around): Said {
  const { done, quiet, gone, tooOld, unknown, untouched, problem, isLeft } = outcome;
  const asked = done + gone + tooOld + unknown + untouched;
  const isOne = asked === 1;
  // Of an event that was not sent again nobody knows how it would have been.
  const isNew = done + tooOld === asked && quiet !== quietBefore;
  const list = isHere ? 'the list' : 'the list in Activity';
  const why = isLeft ? ', because you left the list' : '';
  const parts = [
    problem,
    done > 0 && action === 'discard' && `${eventsOf(done, isOne)} ${done === 1 ? 'was' : 'were'} discarded.`,
    done > 0 && action === 'retry' && againText(eventsOf(done, isOne), done, isOne && isNew && quiet > 0, isHere),
    done > 0 && action === 'retry' && isNew && quietText(quiet, quietBefore, isOne),
    gone > 0 && (isOne ? goneText(stillThere) : severalGone(gone)),
    tooOld > 0 &&
      (isOne
        ? 'The event was only meant for phones, and it is too old for that by now. It can only be discarded.'
        : `${number(tooOld)} ${tooOld === 1 ? 'is' : 'are'} too old by now for phones, and meant for nothing else: only Discard is left.`),
    unknown > 0 &&
      (isOne
        ? `Whether it worked is not known: ${list} shows what is left.`
        : `Whether ${done ? 'another ' : ''}${number(unknown)} ${unknown === 1 ? 'was' : 'were'}${done ? '' : ` ${PAST[action]}`}, is not known: ${list} shows what is left.`),
    untouched > 0 &&
      `${isOne ? 'The event' : number(untouched)} ${untouched === 1 ? 'was' : 'were'} not touched${why}.`,
  ];
  return { kind: problem ? 'bad' : done ? 'good' : 'waiting', text: parts.filter(Boolean).join(' ') };
}

const eventsOf = (done: number, isOne: boolean): string => (isOne ? 'The event' : counted(done, 'event', 'events'));

function againText(events: string, done: number, isQuiet: boolean, isHere: boolean): string {
  const back = isHere ? 'here' : 'in Activity';
  if (done > 1) return `${events} are on their way again. What fails again comes back ${back}.`;
  const quiet = isQuiet ? ', but phones stay quiet: it is more than an hour old by now' : '';
  return `${events} is on its way again${quiet}. If it fails again, it comes back ${back}.`;
}

// Only when it isn't what the page said before the click.
function quietText(quiet: number, quietBefore: number, isOne: boolean): string | null {
  if (isOne) return quiet ? null : 'Phones get it too: it is not an hour old yet.';
  return quiet
    ? `Phones stay quiet for ${number(quiet)} of them, which ${quiet === 1 ? 'is' : 'are'} more than an hour old.`
    : `Phones get ${number(quietBefore)} of them after all, which ${quietBefore === 1 ? 'is' : 'are'} not an hour old yet.`;
}

// Not there any more, or held by something else at that moment: the service
// can't tell, but the list can.
function goneText(stillThere: number | null): string {
  if (stillThere === null) return 'The event was already gone, or something else is working on it right now.';
  return stillThere
    ? 'Something else is working on this event right now, so it was left alone. Try again in a moment.'
    : 'The event was already gone: someone else sent it again or discarded it, or its app took it back.';
}

// They can be on a page of the list that isn't open.
const severalGone = (gone: number): string =>
  gone === 1
    ? '1 was already handled, or is being handled right now.'
    : `${number(gone)} were already handled, or are being handled right now.`;
