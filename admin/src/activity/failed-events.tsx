import { type ComponentProps, Fragment, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { FailedEvent, MeView } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { Button } from '../components/button.js';
import { namesOf } from '../components/filter-bar.js';
import { Icon } from '../components/icon.js';
import { List } from '../components/list.js';
import { Notice } from '../components/notice.js';
import { Section } from '../components/section.js';
import type { EventFilters } from '../filters.js';
import { mayManage } from '../rights.js';
import { messageOf } from '../use-answer.js';
import { counted, number } from '../words.js';
import type { Action, Outcome } from './act.js';
import type { FailedView } from './activity.js';
import { AskDialog } from './ask-dialog.js';
import { keptText, outcomeText, retryNote, type Said, timesOf } from './event-words.js';
import { useRetryNow } from './use-retry-now.js';
import { kept, listOf, openList, stopWork, work } from './work.js';

// After this long a reader knows what an action did. Losing a right during it
// takes the list away sooner.
const READ_MS = 10_000;

interface FailedEventsProps {
  view: FailedView;
  // Of `view`.
  filters: EventFilters;
  me: MeView;
  pageTitle: RefObject<HTMLHeadingElement | null>;
  // Asks for the list again, as far as it is open. Null: that failed.
  reload: () => Promise<FailedView | null>;
  // One more page is open.
  onOlder: () => void;
}

interface Older {
  // The view they follow. With a new one they are in it.
  of: FailedView;
  events: FailedEvent[];
  next: string | null;
}

// What an action did, and where in the list that is said: before or after a
// row, or without one above all.
interface Told extends Said {
  beside: string | null;
  isAfter: boolean;
}

// Events that could not be put in the bell. Whoever may, sends them again or
// discards them.
export function FailedEvents({ view, filters, me, pageTitle, reload, onOlder }: FailedEventsProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLUListElement>(null);
  const [older, setOlder] = useState<Older | null>(null);
  const [asking, setAsking] = useState<{ action: Action; event: FailedEvent | null } | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [told, setTold] = useState<Told | null>(null);
  // `told` for another page, until it was there long enough to be read.
  const elsewhere = useRef<Said>(null);
  const isOpen = useRef(false);
  const list = listOf(filters);
  // Goes with the list: when the filters or the page change, but also when the
  // reader may do something else from now on, and then the address stays.
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      stopWork();
      if (elsewhere.current && openList() === list) kept.set({ by: me.id, said: elsewhere.current });
      // What had it is gone.
      if (document.activeElement === document.body) pageTitle.current?.focus();
    };
  }, [list, me.id, pageTitle]);

  const more = older?.of === view ? older : null;
  const listed = more ? [...view.events, ...more.events] : view.events;
  const events = useRetryNow(listed, view.aheadMs);
  const next = more ? more.next : view.next;
  const mine = events.filter(({ customerId }) => mayManage(me, customerId));
  const actable = numberFor(me, view, next === null ? mine.length : null);

  const showOlder = async () => {
    if (!next) return;
    setIsLoading(true);
    setProblem(null);
    try {
      const page = await api.failedEvents(filters, next);
      onOlder();
      flushSync(() => setOlder({ of: view, events: [...(more?.events ?? []), ...page.events], next: page.next }));
      // The button is gone now: go on with the first of the new rows.
      if (page.next === null) focusRow(rows.current, page.events[0]?.id ?? null);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setIsLoading(false);
    }
  };

  // Shows what is left, says what happened, and goes on with the next event.
  const finish = async (action: Action, asked: FailedEvent[], outcome: Outcome) => {
    const isHere = () => isOpen.current && openList() === list;
    const quietBefore = action === 'retry' ? asked.filter(({ retry }) => retry === 'no-push').length : 0;
    const { done, gone, tooOld, unknown } = outcome;
    const read = isHere() && done + gone + tooOld + unknown > 0 ? await reload() : null;
    const forElsewhere = keptText(action, asked, outcome, quietBefore);
    if (!isHere()) return kept.set({ by: me.id, said: forElsewhere });
    elsewhere.current = forElsewhere;
    const isLeft = ({ id }: FailedEvent) => !read || read.events.some((one) => one.id === id);
    const said = outcomeText(action, outcome, read && asked.filter(isLeft).length, quietBefore);
    // Of all of them it is said above the list.
    const [one] = asked.length === 1 ? asked : [];
    if (!one) return setTold({ ...said, beside: null, isAfter: false });
    const place = events.findIndex(({ id }) => id === one.id);
    const after = events.slice(place).find(isLeft);
    const before = events.slice(0, place).findLast(isLeft);
    setTold({ ...said, beside: (after ?? before)?.id ?? null, isAfter: !after });
  };
  useEffect(() => {
    if (!told) return;
    const timer = setTimeout(() => (elsewhere.current = null), READ_MS);
    return () => clearTimeout(timer);
  }, [told]);
  // Before each action: the same words again are read out only when new.
  const forget = () => {
    setTold(null);
    elsewhere.current = null;
  };
  const askAbout = (action: Action, event: FailedEvent | null) => {
    forget();
    setAsking({ action, event });
  };
  // Once the new list and what is said are there: the buttons that were pressed
  // may be gone.
  useLayoutEffect(() => {
    if (told && !focusRow(rows.current, told.beside)) title.current?.focus();
  }, [told]);

  const retry = async (event: FailedEvent) => {
    forget();
    setRetrying(event.id);
    const outcome = await work('retry', [event]);
    await finish('retry', [event], outcome);
    setRetrying(null);
  };

  const notice = told && <Notice kind={told.kind}>{told.text}</Notice>;
  // Not where its row is, when that is not there (any more).
  const isAbove = !events.some(({ id }) => id === told?.beside);
  const manyCustomers = !filters.customer && view.choices.customers.length > 1;
  const customerOf = (id: string) => view.choices.customers.find((one) => one.id === id)?.name;

  return (
    <Section
      title="Failed events"
      titleRef={title}
      aside={
        // One alone has its own buttons.
        actable > 1 && (
          <div className="actions both">
            <Button disabled={retrying !== null} onClick={() => askAbout('retry', null)}>
              Retry all {number(actable)}
            </Button>
            <Button look="quiet" disabled={retrying !== null} onClick={() => askAbout('discard', null)}>
              Discard all {number(actable)}
            </Button>
          </div>
        )
      }
    >
      {/* Read out. What is seen is beside the rows. */}
      <p role="status" className="unseen">
        {told?.text}
      </p>
      {isAbove && notice}
      {events.length ? (
        <p>
          {introOf(me, view.total, actable > 0)}{' '}
          {me.owner && <span className="mute whole">The worker's log says why.</span>}
        </p>
      ) : (
        <div className="panel pad headline">
          <p className="state good">
            <Icon name="good" />
            {['Nothing failed', namesOf(filters, view.choices).join(', ')].filter(Boolean).join(' for ')}
          </p>
          <p className="small">An event that can't be put in the bell is listed here for 7 days.</p>
        </div>
      )}
      {events.length > 0 && (
        <List ref={rows}>
          {events.map((event) => {
            const { id, app, type, people, customerId, retry: canRetry } = event;
            const canAct = mayManage(me, customerId);
            const note = canAct && retryNote(event);
            const whose = `${type} of ${app}. ${timesOf(event)}`;
            const isBeside = told?.beside === id;
            return (
              <Fragment key={id}>
                {isBeside && !told.isAfter && <li className="told">{notice}</li>}
                <li className="event" data-id={id} tabIndex={-1}>
                  <div>
                    <h3>{type}</h3>
                    <p className="small">{[app, manyCustomers && customerOf(customerId)].filter(Boolean).join(', ')}</p>
                  </div>
                  <div>
                    <p>For {counted(people, 'person', 'people')}</p>
                    <p className="small">{timesOf(event)}</p>
                    {note && (
                      <p className="small note">
                        <Icon name="push-off" />
                        {note}
                      </p>
                    )}
                  </div>
                  {canAct && (
                    <div className="actions">
                      {canRetry !== 'no' && (
                        <RetryButton
                          busy={retrying === id && 'Sending again…'}
                          disabled={retrying !== null && retrying !== id}
                          onClick={() => void retry(event)}
                        >
                          <span>
                            Retry <span className="unseen">{whose}</span>
                          </span>
                        </RetryButton>
                      )}
                      <Button look="quiet" disabled={retrying !== null} onClick={() => askAbout('discard', event)}>
                        <span>
                          Discard <span className="unseen">{whose}</span>
                        </span>
                      </Button>
                    </div>
                  )}
                </li>
                {isBeside && told.isAfter && <li className="told">{notice}</li>}
              </Fragment>
            );
          })}
        </List>
      )}
      {problem && <Notice kind="bad">{problem}</Notice>}
      {next && (
        <Button busy={isLoading && 'Loading…'} onClick={() => void showOlder()}>
          Show older
        </Button>
      )}
      {asking && (
        <AskDialog
          action={asking.action}
          event={asking.event}
          listed={{ events: listed, next, total: view.total, aheadMs: view.aheadMs }}
          filters={filters}
          me={me}
          onClose={() => setAsking(null)}
          onDone={(asked, outcome) => finish(asking.action, asked, outcome)}
        />
      )}
    </Section>
  );
}

// The hour can pass while it has the focus, and then it goes away.
function RetryButton(props: ComponentProps<typeof Button>) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const mine = button.current;
    return () => {
      if (mine && document.activeElement === mine) mine.closest('li')?.focus();
    };
  }, []);
  return <Button ref={button} {...props} />;
}

function focusRow(list: HTMLUListElement | null, id: string | null): boolean {
  const row = [...(list?.children ?? [])].find((one) => (one as HTMLElement).dataset.id === id);
  (row as HTMLElement | undefined)?.focus();
  return row !== undefined;
}

// How many events the reader may act on. `known`: when the whole list is open.
function numberFor(me: MeView, { total, numbers }: FailedView, known: number | null): number {
  if (me.owner || me.customers.every(({ role }) => role === 'manager')) return total;
  if (known !== null) return known;
  return [...numbers].reduce((sum, [customerId, one]) => sum + (mayManage(me, customerId) ? one : 0), 0);
}

// `canAct`: on at least one of them.
function introOf(me: MeView, total: number, canAct: boolean): string {
  const isOne = total === 1;
  const what = `${counted(total, 'event', 'events')} could not be put in the bell, so people are missing news. ${isOne ? 'It' : 'Each'} is kept for 7 days.`;
  if (me.owner) return what;
  if (canAct) return `${what} notify's team can say why.`;
  return `${what} Someone who can change settings can retry or discard ${isOne ? 'it' : 'them'}.`;
}
