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
import { useComeBack } from '../use-come-back.js';
import { number } from '../words.js';
import { Breakdown } from './breakdown.js';
import { Charts } from './charts.js';
import { FilterBar, namesOf } from './filter-bar.js';
import { NoApps, noApps } from './no-apps.js';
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
  // The reader comes back to numbers that are old by now.
  const loadedAt = shown?.loadedAt ?? 0;
  useComeBack(
    useCallback(() => {
      if (Date.now() - loadedAt > OLD_AFTER_MS) void reload(true);
    }, [loadedAt, reload]),
  );

  const isCurrent = shown?.search === search;
  const ofShown = shown ? readFilters(shown.search) : inAddress;
  const known = shown?.view.choices ?? { customers: [], apps: [], types: [] };
  // The types are those of one app, and the next app's come with its numbers.
  const choices = ofShown.app === inAddress.app ? known : { ...known, types: [] };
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
        {seen &&
          isCurrent &&
          (seen.gone ? GONE[seen.gone] : [...problemTitles(seen.view, me), summaryOf(seen.view, filters)].join('. '))}
      </p>
      {view && <Problems view={view} me={me} />}
      <FilterBar filters={filters} choices={choices} onChoose={choose} onClear={showAll} />
      <AnswerProblem answer={isCurrent || !problem ? answer : { ...answer, data: null }} title={heading} />
      {seen && (
        <div className="figures stack" aria-busy={!isCurrent}>
          {seen.gone ? (
            <NothingThere gone={seen.gone} isOwner={me.owner} onShowAll={showAll} />
          ) : (
            <Numbers view={seen.view} filters={ofShown} days={filters.days} me={me} />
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
