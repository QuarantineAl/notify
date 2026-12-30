import { type ReactNode, useRef } from 'react';
import type { MeView } from '../../../service/src/admin/admin.contract.js';
import { goTo } from '../address.js';
import { api, type Dashboard } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { FilterBar, namesOf } from '../components/filter-bar.js';
import { Icon } from '../components/icon.js';
import { NoApps, noApps } from '../components/no-apps.js';
import { GONE, NothingThere } from '../components/nothing-there.js';
import { PageTitle } from '../components/page-title.js';
import type { Filters } from '../filters.js';
import { useFiltered } from '../use-filtered.js';
import { counted, number } from '../words.js';
import { Breakdown } from './breakdown.js';
import { Charts } from './charts.js';
import { countedText, isCounted } from './number-words.js';
import { Problems, problemTitles } from './problems.js';
import { Tiles } from './tiles.js';

const ask = (filters: Filters, signal: AbortSignal, inBackground: boolean) =>
  api.dashboard(filters, signal, inBackground);

interface DashboardPageProps {
  me: MeView;
  // As it is in the address.
  search: string;
}

// How sending goes, for all that the reader may see or what the filters leave.
export function DashboardPage({ me, search }: DashboardPageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { answer, filters, choices, choose, showAll, shown, shownFilters, isCurrent } = useFiltered(
    { path: '/', typed: search, heading },
    ask,
  );
  const view = shown && !shown.gone ? shown.view : null;

  return (
    <>
      <div className="head">
        <PageTitle page="Dashboard" ref={heading}>
          Dashboard
        </PageTitle>
        {view && isCounted(view) && <CountedAt view={view} />}
      </div>
      {/* Read out when something breaks or works again, and what a choice led to. */}
      <p role="status" className="unseen">
        {shown &&
          isCurrent &&
          (shown.gone
            ? GONE[shown.gone]
            : [...problemTitles(shown.view, me), summaryOf(shown.view, filters)].join('. '))}
      </p>
      {view && <Problems view={view} filters={shownFilters} me={me} />}
      <FilterBar filters={filters} choices={choices} onChoose={choose} onClear={showAll} />
      <AnswerProblem answer={answer} title={heading} />
      {shown && (
        <div className="figures stack" aria-busy={!isCurrent}>
          {shown.gone ? (
            <NothingThere gone={shown.gone} isOwner={me.owner} onShowAll={showAll} />
          ) : (
            <Numbers view={shown.view} filters={shownFilters} days={filters.days} me={me} />
          )}
        </div>
      )}
    </>
  );
}

function CountedAt({ view: { countedAt, answeredAt } }: { view: Dashboard }) {
  const { text, isOld } = countedText(countedAt, answeredAt);
  if (!isOld) return <span className="small">{text}</span>;
  return (
    <span className="state bad">
      <Icon name="bad" />
      {text}
    </span>
  );
}

const hasApps = ({ choices }: Dashboard, { customer }: Filters): boolean =>
  choices.apps.some(({ customerId }) => !customer || customerId === customer);

const NOT_COUNTED = 'Nothing was counted yet';

// The same as is seen, in one sentence.
function summaryOf(view: Dashboard, filters: Filters): string {
  if (!hasApps(view, filters)) return noApps(view.choices.customers, filters.customer);
  if (!isCounted(view)) return NOT_COUNTED;
  const names = namesOf(filters, view.choices);
  const { sent, failed } = view.totals;
  return `${names.length ? names.join(', ') : 'Everything'}, ${filters.days} days: ${counted(sent, 'message', 'messages')} sent, ${number(failed)} failed`;
}

interface NumbersProps {
  view: Dashboard;
  // Of the numbers in `view`.
  filters: Filters;
  // As chosen now: a row that is opened while others load keeps them.
  days: Filters['days'];
  me: MeView;
}

function Numbers({ view, filters, days, me }: NumbersProps): ReactNode {
  if (!hasApps(view, filters)) {
    return <NoApps me={me} customers={view.choices.customers} customerId={filters.customer} />;
  }
  if (!isCounted(view)) {
    const { waiting } = view.totals;
    return (
      <p className="panel pad">
        <strong>{NOT_COUNTED}.</strong> notify counts every hour, so the first numbers are here within an hour.
        {waiting.number > 0 && ` ${counted(waiting.number, 'message is', 'messages are')} waiting now.`}
      </p>
    );
  }
  return (
    <>
      <Tiles view={view} filters={filters} />
      <Charts view={view} filters={filters} />
      <Breakdown view={view} filters={{ ...filters, days }} onOpen={(next) => goTo(next, { stay: true })} />
    </>
  );
}
