import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import type { MeView } from '../../../service/src/admin/admin.contract.js';
import { type Address, goTo } from '../address.js';
import { api, ApiError, type Dashboard } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { PageTitle } from '../components/page-title.js';
import { changeFilters, type Filters, type Gone, knownFilters, readFilters, writeFilters } from '../filters.js';
import { useAnswer } from '../use-answer.js';
import { Breakdown } from './breakdown.js';
import { Charts } from './charts.js';
import { FilterBar, namesOf } from './filter-bar.js';
import { NoApps } from './no-apps.js';
import { counted, countedText, isCounted } from './number-words.js';
import { Problems, problemTitles } from './problems.js';
import { Tiles } from './tiles.js';

const OLD_AFTER_MS = 5 * 60_000;

interface Shown {
  // The filters it was asked with, as they are written in the address.
  search: string;
  view: Dashboard;
  // When the filters name something that isn't there. `view` is of everything
  // then, and only good for what can be chosen.
  gone: Gone | null;
  // By this device's clock.
  loadedAt: number;
}

async function ask(search: string, signal: AbortSignal, inBackground: boolean): Promise<Shown> {
  const filters = readFilters(search);
  const shown = (view: Dashboard, gone: Gone | null) => ({ search, view, gone, loadedAt: Date.now() });
  try {
    return shown(await api.dashboard(filters, signal, inBackground), null);
  } catch (error) {
    if (!(error instanceof ApiError && error.kind === 'not-found')) throw error;
    const view = await api.dashboard({ days: filters.days }, signal, inBackground);
    return shown(view, knownFilters(filters, view.choices).gone);
  }
}

const addressOf = (filters: Filters): Address => `/${writeFilters(filters)}`;

interface DashboardPageProps {
  me: MeView;
  // As it is in the address.
  search: string;
}

// How sending goes, for all that the reader may see or what the filters leave.
export function DashboardPage({ me, search: typed }: DashboardPageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const inAddress = readFilters(typed);
  const search = writeFilters(inAddress);
  useEffect(() => {
    if (typed !== search) goTo(`/${search}`, { replace: true, stay: true });
  }, [typed, search]);

  const answer = useAnswer(
    useCallback((signal: AbortSignal, inBackground: boolean) => ask(search, signal, inBackground), [search]),
  );
  const { data: shown, problem, reload } = answer;
  useLookAgain(shown?.loadedAt ?? 0, reload);

  const isCurrent = shown?.search === search;
  const choices = shown?.view.choices ?? { customers: [], apps: [], types: [] };
  // What is gone can't be chosen, so the next choice goes on without it.
  const filters = isCurrent && shown.gone ? knownFilters(inAddress, choices).kept : inAddress;
  const choose = (change: Partial<Filters>) => goTo(addressOf(changeFilters(filters, change, choices)), { stay: true });
  const showAll = () => {
    goTo(addressOf({ days: filters.days }), { stay: true });
    // The button goes away.
    heading.current?.focus({ preventScroll: true });
  };

  // Numbers of other filters stay only until the new ones are there or fail.
  const seen = shown && (isCurrent || !problem) ? shown : null;
  const view = seen && !seen.gone ? seen.view : null;
  const ofShown = seen ? readFilters(seen.search) : filters;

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
        {view && isCurrent && [...problemTitles(view, me), summaryOf(view, filters)].join('. ')}
      </p>
      {view && <Problems view={view} me={me} />}
      <FilterBar filters={filters} choices={choices} onChoose={choose} onClear={showAll} />
      <AnswerProblem answer={isCurrent || !problem ? answer : { ...answer, data: null }} title={heading} />
      {seen && (
        <div className="figures stack" aria-busy={!isCurrent}>
          {seen.gone ? (
            <NothingThere gone={seen.gone} isOwner={me.owner} onShowAll={showAll} />
          ) : (
            <Numbers view={seen.view} filters={ofShown} me={me} onChoose={choose} />
          )}
        </div>
      )}
    </>
  );
}

// When the reader comes back to numbers that are old by now.
function useLookAgain(loadedAt: number, reload: (inBackground: boolean) => Promise<boolean>): void {
  useEffect(() => {
    const comeBack = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt > OLD_AFTER_MS) void reload(true);
    };
    document.addEventListener('visibilitychange', comeBack);
    return () => document.removeEventListener('visibilitychange', comeBack);
  }, [loadedAt, reload]);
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

function summaryOf({ totals, choices }: Dashboard, filters: Filters): string {
  const names = namesOf(filters, choices);
  return `${names.length ? names.join(', ') : 'Everything'}, ${filters.days} days: ${counted(totals.sent, 'message', 'messages')} sent, ${totals.failed} failed`;
}

interface NumbersProps {
  view: Dashboard;
  filters: Filters;
  me: MeView;
  onChoose: (change: Partial<Filters>) => void;
}

function Numbers({ view, filters, me, onChoose }: NumbersProps): ReactNode {
  const hasApps = view.choices.apps.some(({ customerId }) => !filters.customer || customerId === filters.customer);
  if (!hasApps) return <NoApps me={me} customers={view.choices.customers} customerId={filters.customer} />;
  if (!isCounted(view)) {
    return (
      <>
        <Tiles view={view} />
        <p className="panel pad">
          <strong>Nothing was counted yet.</strong> notify counts every hour, so the first numbers are here within an
          hour.
        </p>
      </>
    );
  }
  return (
    <>
      <Tiles view={view} />
      <Charts view={view} filters={filters} />
      <Breakdown view={view} filters={filters} onChoose={onChoose} />
    </>
  );
}

const GONE: Record<Gone, string> = {
  customer: 'There is no such customer',
  app: 'There is no such app',
  type: 'There is no such type',
};

// Never zeros: they would look like numbers.
function NothingThere({ gone, isOwner, onShowAll }: { gone: Gone; isOwner: boolean; onShowAll: () => void }) {
  return (
    <div className="panel pad headline">
      <h2>{GONE[gone]}</h2>
      <p>
        The address may be incomplete or old{isOwner ? '' : ", or it is of something you can't see"}. Choose something
        else above, or look at everything.
      </p>
      <Button look="main" onClick={onShowAll}>
        Show everything
      </Button>
    </div>
  );
}
