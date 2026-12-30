import { useCallback, useState } from 'react';
import { flushSync } from 'react-dom';
import type { FailedEvent, MeView } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { Notice } from '../components/notice.js';
import type { EventFilters } from '../filters.js';
import { mayManage } from '../rights.js';
import { useAnswer } from '../use-answer.js';
import { counted, number } from '../words.js';
import { type Action, type Outcome, STEP } from './act.js';
import { aboutEvents } from './event-words.js';
import { useRetryNow } from './use-retry-now.js';
import { work } from './work.js';

interface AskDialogProps {
  action: Action;
  // The one it is about, or null for all.
  event: FailedEvent | null;
  // The list as the reader sees it, and where it goes on.
  listed: { events: FailedEvent[]; next: string | null; total: number; aheadMs: number };
  filters: EventFilters;
  me: MeView;
  onClose: () => void;
  // Called once it is closed.
  onDone: (asked: FailedEvent[], outcome: Outcome) => Promise<void>;
}

const NAMES: Record<Action, { verb: string; busy: string }> = {
  retry: { verb: 'Retry', busy: 'Sending again…' },
  discard: { verb: 'Discard', busy: 'Discarding…' },
};

// Asks before events are discarded, and before anything is done to all of them.
export function AskDialog({ action, event, listed, filters, me, onClose, onDone }: AskDialogProps) {
  const { verb, busy } = NAMES[action];
  const [finished, setFinished] = useState<number | null>(null);
  // As they were when this opened: the page behind it may change.
  const [{ list, among, reader }] = useState({ list: listed, among: filters, reader: me });
  const [read, setRead] = useState(list.events.length);

  // The rest of the list, to say exactly what will happen. It goes on after
  // the last one that was listed, so what failed since then is not in it.
  const readAll = useCallback(
    async (signal: AbortSignal): Promise<FailedEvent[]> => {
      const events = [...list.events];
      for (let next = event ? null : list.next; next;) {
        const page = await api.failedEvents(among, next, signal);
        events.push(...page.events);
        next = page.next;
        setRead(events.length);
      }
      return events;
    },
    [event, list, among],
  );
  const { data, problem, busy: isReading, reload } = useAnswer(readAll);
  const known = list.next ? data : list.events;
  const mine = event ? [event] : (known?.filter(({ customerId }) => mayManage(reader, customerId)) ?? null);
  // While it is open, the hour of some can pass.
  const now = useRetryNow(mine ?? [], list.aheadMs);
  const all = mine && now;
  const events = all && (action === 'retry' ? all.filter(({ retry }) => retry !== 'no') : all);

  const start = async (asked: FailedEvent[]) => {
    setFinished(0);
    const outcome = await work(action, asked, setFinished);
    // It closes first: the page behind it can't have the focus before.
    flushSync(onClose);
    await onDone(asked, outcome);
  };

  const isWorking = finished !== null;
  return (
    <Dialog title={event ? `${verb} this event?` : `${verb} all?`} onClose={onClose} locked={isWorking} calm>
      {all && events && <Question action={action} event={event} all={all} events={events} />}
      <div role="status">
        {!all && !problem && (
          <p className="mute">
            Reading the list, {number(read)} of {number(list.total)}…
          </p>
        )}
        {problem && <Notice kind="bad">{problem}</Notice>}
        {isWorking && events && events.length > STEP && (
          <Notice kind="waiting">
            {number(finished)} of {number(events.length)} done
          </Notice>
        )}
      </div>
      <div className="actions">
        {events && events.length > 0 && (
          <Button look="main" busy={isWorking && busy} onClick={() => void start(events)}>
            {event ? verb : `${verb} ${counted(events.length, 'event', 'events')}`}
          </Button>
        )}
        {problem && (
          <Button look="main" busy={isReading && 'Trying…'} onClick={() => void reload()}>
            Try again
          </Button>
        )}
        <Button onClick={onClose} disabled={isWorking}>
          {events?.length === 0 ? 'Close' : 'Cancel'}
        </Button>
      </div>
    </Dialog>
  );
}

interface QuestionProps {
  action: Action;
  event: FailedEvent | null;
  // Those the reader may act on, and of them those that this is done to.
  all: FailedEvent[];
  events: FailedEvent[];
}

function Question({ action, event, all, events }: QuestionProps) {
  if (event) {
    return (
      <>
        <p>
          {event.type} of {event.app}, for {counted(event.people, 'person', 'people')}.
        </p>
        <p>People who don't have it yet will never get it. That can't be undone.</p>
      </>
    );
  }
  if (action === 'discard') {
    return (
      <>
        <p>{aboutEvents(events)}.</p>
        <p>People who don't have this news yet will never get it. That can't be undone.</p>
      </>
    );
  }
  const quiet = events.filter(({ retry }) => retry === 'no-push').length;
  const tooOld = all.length - events.length;
  return (
    <>
      <p>{events.length ? `${aboutEvents(events)}.` : 'None of them can be sent again.'}</p>
      {quiet > 0 && (
        <p>
          {quiet === events.length ? 'All' : number(quiet)} {quiet === 1 ? 'is' : 'are'} more than an hour old: phones
          stay quiet for {quiet === 1 ? 'it' : 'them'}. The bell and the daily email get {quiet === 1 ? 'it' : 'them'}{' '}
          as usual.
        </p>
      )}
      {tooOld > 0 && (
        <p>
          {number(tooOld)} can only be discarded: {tooOld === 1 ? 'it was' : 'they were'} only meant for phones, and{' '}
          {tooOld === 1 ? 'is' : 'are'} too old for that.
        </p>
      )}
    </>
  );
}
