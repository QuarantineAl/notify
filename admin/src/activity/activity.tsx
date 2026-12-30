import { useCallback, useRef } from 'react';
import type { FailedEvent, MeView } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Button } from '../components/button.js';
import { FilterBar, namesOf } from '../components/filter-bar.js';
import { NoApps, noApps } from '../components/no-apps.js';
import { GONE, NothingThere } from '../components/nothing-there.js';
import { PageTitle } from '../components/page-title.js';
import { type Choices, type Filters, inEvents, writeFilters } from '../filters.js';
import { mayManage } from '../rights.js';
import { useFiltered } from '../use-filtered.js';
import { counted } from '../words.js';
import { FailedEvents } from './failed-events.js';
import { FindPerson } from './find-person.js';

export interface FailedView {
  choices: Choices;
  // The newest first, as many pages as were asked for.
  events: FailedEvent[];
  // Of all pages, and for each customer.
  total: number;
  numbers: Map<string, number>;
  next: string | null;
  // How far the server's clock is ahead of this device's.
  aheadMs: number;
}

interface ActivityPageProps {
  me: MeView;
  // As it is in the address.
  search: string;
}

// The events that failed for good, and what one person was sent.
export function ActivityPage({ me, search }: ActivityPageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const finder = useRef<HTMLHeadingElement>(null);
  // How many pages of the list are open, so that asking again keeps them.
  const pages = useRef({ of: '', number: 1 });
  // The newest answer, for who asked for it.
  const newest = useRef<FailedView>(null);

  const ask = useCallback(async (filters: Filters, signal: AbortSignal, inBackground: boolean): Promise<FailedView> => {
    const of = writeFilters(filters);
    if (pages.current.of !== of) pages.current = { of, number: 1 };
    const asked = inEvents(filters);
    // What can be chosen, and how many events each customer has, is in the
    // dashboard's answer.
    const [{ choices, problems, answeredAt }, first] = await Promise.all([
      api.dashboard({ ...asked, days: filters.days }, signal, inBackground),
      api.failedEvents(asked, null, signal, inBackground),
    ]);
    const aheadMs = answeredAt.getTime() - Date.now();
    const { total } = first;
    let { events, next } = first;
    for (let page = 1; page < pages.current.number && next; page++) {
      const older = await api.failedEvents(asked, next, signal, inBackground);
      events = [...events, ...older.events];
      next = older.next;
    }
    const numbers = new Map(
      problems.flatMap((problem) => (problem.kind === 'events' ? [[problem.customerId, problem.number]] : [])),
    );
    newest.current = { choices, events, total, numbers, next, aheadMs };
    return newest.current;
  }, []);

  const { answer, filters, choices, choose, showAll, shown, shownFilters, isCurrent } = useFiltered(
    { path: '/activity', typed: search, heading },
    ask,
  );
  const view = shown && !shown.gone ? shown.view : null;
  const isOfCustomer = ({ customerId }: Choices['apps'][number]) =>
    !filters.customer || customerId === filters.customer;
  const hasApps = choices.apps.some(isOfCustomer);
  const findable = choices.apps.filter((one) => isOfCustomer(one) && mayManage(me, one.customerId));

  return (
    <>
      <div className="head">
        <PageTitle page="Activity" ref={heading}>
          Activity
        </PageTitle>
        {view && view.events.length > 0 && findable.length > 0 && (
          <Button
            onClick={() => {
              finder.current?.scrollIntoView();
              finder.current?.focus({ preventScroll: true });
            }}
          >
            Find a person
          </Button>
        )}
      </div>
      {/* Read out: what a choice led to. */}
      <p role="status" className="unseen">
        {shown &&
          isCurrent &&
          (shown.gone
            ? GONE[shown.gone]
            : hasApps
              ? [
                  ...namesOf(inEvents(filters), choices),
                  counted(shown.view.total, 'failed event', 'failed events'),
                ].join(', ')
              : noApps(choices.customers, filters.customer))}
      </p>
      <FilterBar filters={inEvents(filters)} choices={choices} onChoose={choose} onClear={showAll} />
      <AnswerProblem answer={answer} title={heading} />
      {shown && (
        <div className="figures stack" aria-busy={!isCurrent}>
          {shown.gone ? (
            <NothingThere gone={shown.gone} isOwner={me.owner} onShowAll={showAll} />
          ) : hasApps ? (
            <FailedEvents
              // Another list: nothing that is said about this one stays.
              key={shown.search}
              view={shown.view}
              filters={inEvents(shownFilters)}
              me={me}
              pageTitle={heading}
              reload={async () => ((await answer.reload()) ? newest.current : null)}
              onOlder={() => pages.current.number++}
            />
          ) : (
            <NoApps me={me} customers={choices.customers} customerId={filters.customer} />
          )}
        </div>
      )}
      {findable.length > 0 && (
        <FindPerson
          // Someone found in an app doesn't stay under another one.
          key={`${filters.customer} ${filters.app}`}
          titleRef={finder}
          apps={findable}
          filtered={filters.app}
          choices={choices}
        />
      )}
    </>
  );
}
