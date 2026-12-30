import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { FailedEvent, MeView } from '../../../service/src/admin/admin.contract.js';
import { failureOf } from '../../../service/src/common/failures.js';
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
import { act, type Action, type Outcome } from './act.js';
import type { FailedView } from './activity.js';
import { AskDialog } from './ask-dialog.js';
import { outcomeText, retryNote, type Said, timesOf } from './event-words.js';

interface FailedEventsProps {
  view: FailedView;
  // Of `view`.
  filters: EventFilters;
  me: MeView;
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
export function FailedEvents({ view, filters, me, reload, onOlder }: FailedEventsProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLUListElement>(null);
  const [older, setOlder] = useState<Older | null>(null);
  const [asking, setAsking] = useState<{ action: Action; event: FailedEvent | null } | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [told, setTold] = useState<Told | null>(null);

  const more = older?.of === view ? older : null;
  const events = more ? [...view.events, ...more.events] : view.events;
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
    const { done, gone, tooOld, unknown } = outcome;
    const read = done + gone + tooOld + unknown > 0 ? await reload() : null;
    const isLeft = ({ id }: FailedEvent) => !read || read.events.some((one) => one.id === id);
    const said = outcomeText(action, outcome, read && asked.filter(isLeft).length);
    // Of all of them it is said above the list.
    const [one] = asked.length === 1 ? asked : [];
    if (!one) return setTold({ ...said, beside: null, isAfter: false });
    const place = events.findIndex(({ id }) => id === one.id);
    const after = events.slice(place).find(isLeft);
    const before = events.slice(0, place).findLast(isLeft);
    setTold({ ...said, beside: (after ?? before)?.id ?? null, isAfter: !after });
  };
  // Once the new list and what is said are there: the buttons that were pressed
  // may be gone.
  useLayoutEffect(() => {
    if (told && !focusRow(rows.current, told.beside)) title.current?.focus();
  }, [told]);

  const retry = async (event: FailedEvent) => {
    setTold(null);
    setRetrying(event.id);
    const outcome = await act('retry', [event], api.actOnFailedEvents);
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
          <div className="actions">
            <Button disabled={retrying !== null} onClick={() => setAsking({ action: 'retry', event: null })}>
              Retry all {number(actable)}
            </Button>
            <Button disabled={retrying !== null} onClick={() => setAsking({ action: 'discard', event: null })}>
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
        <p>{introOf(me, view.total, actable > 0)}</p>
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
                    <p className="small">
                      {whyOf(event)} {note}
                    </p>
                  </div>
                  {canAct && (
                    <div className="actions">
                      {canRetry !== 'no' && (
                        <Button
                          busy={retrying === id && 'Sending again…'}
                          disabled={retrying !== null && retrying !== id}
                          onClick={() => void retry(event)}
                        >
                          <span>
                            Retry <span className="unseen">{whose}</span>
                          </span>
                        </Button>
                      )}
                      <Button
                        look="quiet"
                        disabled={retrying !== null}
                        onClick={() => setAsking({ action: 'discard', event })}
                      >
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
          listed={{ events, next, total: view.total }}
          filters={filters}
          me={me}
          onClose={() => setAsking(null)}
          onDone={(asked, outcome) => finish(asking.action, asked, outcome)}
        />
      )}
    </Section>
  );
}

// The usual sentence is about the bell, and what can't be sent again was never
// meant for it.
const whyOf = ({ code, retry }: FailedEvent): string =>
  retry === 'no' ? 'It could not be sent.' : failureOf(code).meaning;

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
  if (me.owner) return `${what} The worker's log says why.`;
  if (canAct) return `${what} notify's team can say why.`;
  return `${what} Someone who can change settings can retry or discard ${isOne ? 'it' : 'them'}.`;
}
